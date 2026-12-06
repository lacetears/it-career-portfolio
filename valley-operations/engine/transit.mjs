export const dateKey = date => date.replaceAll('-', '');

const dayFields = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

export function activeServices(feed, date) {
  const key = dateKey(date);
  const field = dayFields[new Date(date + 'T00:00:00Z').getUTCDay()];
  const active = new Set(feed.calendar
    .filter(row => row.start_date <= key && key <= row.end_date && row[field] === '1')
    .map(row => row.service_id));
  for (const row of feed.exceptions) {
    if (row.date !== key) continue;
    if (row.exception_type === '1') active.add(row.service_id);
    if (row.exception_type === '2') active.delete(row.service_id);
  }
  return active;
}

export function reach(feed, { origin, date, start, deadline, transfers }) {
  const day = new Date(date + 'T00:00:00Z');
  day.setUTCDate(day.getUTCDate() - 1);
  const previousDate = day.toISOString().slice(0, 10);
  const today = activeServices(feed, date);
  const yesterday = activeServices(feed, previousDate);
  const candidates = [];
  for (const trip of feed.trips) {
    if (today.has(trip[1])) candidates.push([trip, 0]);
    if (yesterday.has(trip[1]) && trip[3].at(-1)?.[2] >= 86400) {
      candidates.push([trip, -86400]);
    }
  }

  let frontier = new Map([[origin, { arrival: start, legs: [] }]]);
  const best = new Map(frontier);
  for (let round = 0; round <= transfers && frontier.size; round++) {
    const next = new Map();
    for (const [[route, , , times], offset] of candidates) {
      let boarded;
      for (const [stop, rawArrival, rawDeparture, pickup, dropoff] of times) {
        const arrival = rawArrival + offset;
        const departure = rawDeparture + offset;
        if (boarded && dropoff && stop !== boarded.from && arrival <= deadline &&
            arrival < (best.get(stop)?.arrival ?? Infinity) &&
            arrival < (next.get(stop)?.arrival ?? Infinity)) {
          next.set(stop, {
            arrival,
            legs: [...boarded.previous.legs, { route, from: boarded.from, to: stop,
              departure: boarded.departure, arrival }]
          });
        }
        const connection = frontier.get(stop);
        const ready = (connection?.arrival ?? Infinity) + (round ? 180 : 0);
        if (!boarded && pickup && ready <= departure && departure <= deadline) {
          boarded = { from: stop, departure, previous: connection };
        }
      }
    }
    for (const [stop, journey] of next) best.set(stop, journey);
    frontier = next;
  }
  best.delete(origin);
  return [...best].map(([stop, journey]) => ({ stop, ...journey }))
    .sort((a, b) => a.arrival - b.arrival || a.stop.localeCompare(b.stop));
}
