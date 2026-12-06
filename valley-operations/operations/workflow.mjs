export const roles = ['planner','transit reviewer','vendor','permit reviewer'];
export const transitions = {
  transit: {
    draft: {submit:['planner','submitted',true]},
    submitted: {approve:['transit reviewer','approved'], return:['transit reviewer','changes requested']},
    'changes requested': {submit:['planner','submitted',true]},
  },
  permit: {
    draft: {submit:['vendor','submitted',true]},
    submitted: {approve:['permit reviewer','preparation reviewed'], return:['permit reviewer','changes requested']},
    'changes requested': {submit:['vendor','submitted',true]},
  }
};
export const editRole = {transit:'planner',permit:'vendor'};
export const reviewRole = {transit:'transit reviewer',permit:'permit reviewer'};
export function permitted(record, actor) {
  return record.workspace === actor.workspace && (actor.role === reviewRole[record.kind] ||
    (actor.role === editRole[record.kind] && record.owner === actor.id));
}
export function decision(record, actor, action) {
  const step = transitions[record.kind]?.[record.status]?.[action];
  if (!permitted(record,actor) || !step || step[0] !== actor.role) return null;
  return step[1];
}
