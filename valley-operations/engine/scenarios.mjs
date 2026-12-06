import {destinationAccess, walkingModel} from './destinations.mjs';
import {reach} from './transit.mjs';

export function compareService(feed, baseline, proposal) {
  const run = ({omitRoute, ...inputs}) => reach(omitRoute
    ? {...feed, trips: feed.trips.filter(([route]) => route !== omitRoute)} : feed, inputs);
  const before = run(baseline);
  const after = run(proposal);
  const prior = new Map(before.map(item => [item.stop, item]));
  const next = new Map(after.map(item => [item.stop, item]));
  const rows = [...new Set([...prior.keys(), ...next.keys()])].map(stop => {
    const a = prior.get(stop);
    const b = next.get(stop);
    return {stop, before:a, after:b, change:!a ? 'gained' : !b ? 'lost'
      : b.arrival === a.arrival ? 'unchanged' : b.arrival < a.arrival ? 'earlier' : 'later'};
  });
  const first = destinationAccess(feed,before,baseline);
  const second = destinationAccess(feed,after,proposal);
  return {before:before.length, after:after.length, rows, walkingModel,
    destinations:first.map(({place,result}, i) => ({place,before:result,after:second[i].result}))};
}
