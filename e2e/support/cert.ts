/**
 * A throwaway certificate for the stand-in hosts, minted in memory per run.
 *
 * `wire.ts` has to answer as api.github.com over TLS, because that is the only
 * address the app's Content-Security-Policy lets it call. The browser contexts
 * are told to accept it (`ignoreHTTPSErrors`), so it proves nothing and signs
 * for nobody — and because it is generated here, no private key is ever written
 * to disk or committed.
 *
 * The encoding is the smallest X.509 v3 certificate a browser will parse. Node
 * can sign one but not build one, and this repository takes no dependency for
 * it.
 */

import { generateKeyPairSync, randomBytes, sign } from 'node:crypto'

function tlv(tag: number, body: Buffer): Buffer {
  const size = body.length
  const length =
    size < 0x80 ? [size] : size < 0x100 ? [0x81, size] : [0x82, size >> 8, size & 0xff]
  return Buffer.concat([Buffer.from([tag, ...length]), body])
}

const sequence = (...parts: Buffer[]) => tlv(0x30, Buffer.concat(parts))
const setOf = (...parts: Buffer[]) => tlv(0x31, Buffer.concat(parts))
const oid = (hex: string) => tlv(0x06, Buffer.from(hex, 'hex'))
const utf8 = (text: string) => tlv(0x0c, Buffer.from(text, 'utf8'))
const bitString = (body: Buffer) => tlv(0x03, Buffer.concat([Buffer.from([0]), body]))
const explicit = (index: number, body: Buffer) => tlv(0xa0 + index, body)

function integer(bytes: Buffer): Buffer {
  // A leading high bit would read as a negative number.
  return tlv(0x02, bytes[0] >= 0x80 ? Buffer.concat([Buffer.from([0]), bytes]) : bytes)
}

/** `YYYYMMDDHHMMSSZ` */
function generalizedTime(at: Date): Buffer {
  const text = at.toISOString().slice(0, 19).replaceAll('-', '').replaceAll(':', '').replace('T', '')
  return tlv(0x18, Buffer.from(`${text}Z`, 'ascii'))
}

const ECDSA_WITH_SHA256 = sequence(oid('2a8648ce3d040302'))
const COMMON_NAME = oid('550403')
const SUBJECT_ALT_NAME = oid('551d11')

export interface Certificate {
  key: string
  cert: string
}

export function mintCertificate(hosts: readonly string[]): Certificate {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const day = 24 * 60 * 60 * 1000
  const name = sequence(setOf(sequence(COMMON_NAME, utf8('meridian e2e stand-in'))))
  const altNames = sequence(...hosts.map(host => tlv(0x82, Buffer.from(host, 'ascii'))))

  const body = sequence(
    explicit(0, integer(Buffer.from([2]))),
    integer(randomBytes(8)),
    ECDSA_WITH_SHA256,
    name,
    sequence(generalizedTime(new Date(Date.now() - day)), generalizedTime(new Date(Date.now() + day))),
    name,
    publicKey.export({ type: 'spki', format: 'der' }),
    explicit(3, sequence(sequence(SUBJECT_ALT_NAME, tlv(0x04, altNames))))
  )
  const certificate = sequence(body, ECDSA_WITH_SHA256, bitString(sign('sha256', body, privateKey)))

  const lines = certificate.toString('base64').match(/.{1,64}/g) ?? []
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    cert: `-----BEGIN CERTIFICATE-----\n${lines.join('\n')}\n-----END CERTIFICATE-----\n`,
  }
}
