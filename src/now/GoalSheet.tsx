/**
 * The goal editor over the lake: a habit added to a light from inside it, or one
 * changed from its own month.
 *
 * It is Direction's editor, over Direction's own door to the store, and not a
 * second one. What it needs is read when a light is opened rather than when the
 * editor is, so that the field is there in the tap that asked for it: a phone
 * brings its keyboard up for that and for nothing later.
 */

import { useMemo, useState } from 'react';

import { Sheet } from '../components/lake/Sheet';
import type { LightVM } from './viewModel';
import { useLayers } from '../hooks/useLayer';
import { closeLayer } from '../lib/layers';
import '../views/direction/direction.css';
import type { DirectionGateway } from '../views/direction/gateway';
import { GoalEditor } from '../views/direction/GoalEditor';
import { Problem, Remove } from '../views/direction/parts';
import { DirectionContext, useDirection, useSnapshot, useWrite } from '../views/direction/useDirection';
import type { GoalAsked } from './goalLayer';
import { openGoal } from './goalLayer';

function Body({ asked, onDone }: { asked: GoalAsked; onDone: () => void }) {
  return asked.kind === 'add' ? <GoalEditor area={asked.area} onDone={onDone} /> : <Existing asked={asked} onDone={onDone} />;
}

function Existing({ asked, onDone }: { asked: Extract<GoalAsked, { goalId: string }>; onDone: () => void }) {
  const { goal, gateway } = useGoal(asked.goalId);
  const { failed, run } = useWrite();
  if (goal === undefined) return <p className="lk-text">It is no longer among what you keep here.</p>;
  const title = goal.name ?? goal.text;
  return (
    <>
      <GoalEditor area={goal.area} goal={goal} counting={asked.kind === 'count'} onDone={onDone} />
      <div className="lkd-actions">
        <Remove
          what={title}
          onRemove={() =>
            void run(() => gateway.removeGoal(goal.id)).then(removed => {
              if (removed) onDone();
            })
          }
        />
      </div>
      {failed ? <Problem>It was not removed. Nothing has changed; try again.</Problem> : null}
    </>
  );
}

function useGoal(goalId: string) {
  const { snapshot, gateway } = useDirection();
  return { goal: snapshot.profile.goals.find(one => one.id === goalId), gateway };
}

function Editing({ gateway, lights, asked }: { gateway: DirectionGateway; lights: readonly LightVM[]; asked: GoalAsked | null }) {
  const { snapshot, failed, refresh } = useSnapshot(gateway);
  const screen = useMemo(() => (snapshot ? { gateway, snapshot, refresh } : null), [gateway, snapshot, refresh]);
  // The one that was open, for as long as the sheet takes to leave.
  const [kept, setKept] = useState(asked);
  if (asked !== null && asked.layer !== kept?.layer) setKept(asked);
  if (kept === null) return null;

  const area = kept.kind === 'add' ? kept.area : snapshot?.profile.goals.find(goal => goal.id === kept.goalId)?.area;
  const light = lights.find(item => item.area === area);
  const close = () => closeLayer(kept.layer);
  return (
    <Sheet
      open={asked !== null}
      onClose={close}
      label={kept.kind === 'add' ? 'A new habit' : 'Change a habit'}
      kicker={light?.label}
      world={light}
      title={kept.kind === 'add' ? 'A new habit' : kept.kind === 'count' ? 'Count it' : 'Change it'}
      initialFocus="first-field"
    >
      <div className="lkd-kit" data-area={area}>
        {screen !== null ? (
          <DirectionContext.Provider value={screen}>
            <Body key={kept.layer} asked={kept} onDone={close} />
          </DirectionContext.Provider>
        ) : failed ? (
          <Problem>This could not be read just now. Nothing has changed; close it and try again.</Problem>
        ) : null}
      </div>
    </Sheet>
  );
}

export function GoalSheet({ gateway, lights }: { gateway: DirectionGateway; lights: readonly LightVM[] }) {
  const layers = useLayers();
  // Nothing is read for somebody who is only looking at the lake.
  const near = layers.some(id => id.startsWith('sheet:light:') || id.startsWith('sheet:habit:') || id.startsWith('sheet:goal:'));
  return near ? <Editing gateway={gateway} lights={lights} asked={openGoal(layers)} /> : null;
}
