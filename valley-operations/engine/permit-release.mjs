import {makePacket} from './permit-rules.mjs';
import {releases} from './permit-release-data.mjs';

export function releasedPacket(answers, date, history = releases) {
  const active = new Map();
  for (const {draft} of history) {
    if (draft.date > date) continue;
    const current = active.get(draft.rule);
    if (!current || current.date <= draft.date) active.set(draft.rule,draft);
  }
  return makePacket(answers).map(rule => {
    const draft = active.get(rule.id);
    if (!draft) return rule;
    return {...rule,revision:draft.date,en:[rule.en[0],draft.en],es:[rule.es[0],draft.es]};
  });
}

export function localServiceDate() {
  return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',
    year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
}
