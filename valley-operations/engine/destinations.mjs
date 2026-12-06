export const destinations = [
  {name:'McAllen Main Library', address:'4001 N. 23rd St.', lat:26.24170, lon:-98.24220,
    source:'https://www.mcallenlibrary.net/locations', coordinatesSource:'https://aroundus.com/p/5259355-mcallen-public-library'},
  {name:'McAllen Convention Center', address:'700 Convention Center Blvd.', lat:26.200931, lon:-98.259321,
    source:'https://tx-hidalgocounty.civicplus.com/DocumentCenter/View/61338/ED-Nov-2022-Schedule-edit?bidId=#page=1',
    coordinatesSource:'https://latitude.to/articles-by-country/us/united-states/171553/mcallen-convention-center'}
];

export const walkingModel = {maxMeters:500, metersPerSecond:1, distanceMultiplier:1.35};
function meters(lat, lon, target) {
  const toRadians = degrees => degrees * Math.PI / 180;
  const a = Math.sin(toRadians(target.lat-lat)/2)**2 +
    Math.cos(toRadians(lat))*Math.cos(toRadians(target.lat))*Math.sin(toRadians(target.lon-lon)/2)**2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1,a)));
}

export function destinationAccess(feed, journeys, scenario, places = destinations, model = walkingModel) {
  const origin = {stop:scenario.origin, arrival:scenario.start, legs:[]};
  return places.map(place => {
    let best = null;
    for (const journey of [origin,...journeys]) {
      const [,lon,lat] = feed.stops[journey.stop];
      const walkingMeters = Math.ceil(meters(lat,lon,place)*model.distanceMultiplier);
      if (walkingMeters > model.maxMeters) continue;
      const walkingSeconds = Math.ceil(walkingMeters/model.metersPerSecond);
      const arrival = journey.arrival + walkingSeconds;
      if (arrival <= scenario.deadline && (!best || arrival < best.arrival)) {
        best = {...journey, arrival, walkingMeters, walkingSeconds};
      }
    }
    return {place, result:best};
  });
}
