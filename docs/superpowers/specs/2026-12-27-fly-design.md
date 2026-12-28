# Fly: a route map

Date: 2026-12-27
Status: built. Replaces an earlier design that dealt shelves of suggested
flights matched to installed aircraft and liveries. That was built, tried and
turned down: the routes should start from an airport, not from what is owned.

## Why

The app is opened to find ideas for what to fly and where. The way in is a
place: click an airport, see where airlines go from it, then narrow by aircraft
and by airline.

## What it does

1. Fly opens on a map of the airports that are yours (add-ons, then the sim's
   handcrafted ones, unless switched off) and that airlines fly from.
2. Choosing one draws every route from it, with a list beside the map. All
   destinations show; the ones you have stand out and are listed first, then
   the busiest, then the nearest.
3. Four filters work together: aircraft type (wide-body, narrow-body, regional,
   turboprop, piston), aircraft, airline, and only airports I have. Each menu
   offers only what still leads somewhere. The aircraft need not be installed.
4. A destination shows its airlines, their aircraft and the distance, and can be
   carried on from. Back retraces the way.
5. A scenery page has "Show routes" for its airports.

Real short hops by small airliners are kept. Made-up ones are not offered.

## How sure it is

A route is always a real one. Which aircraft flies it is either on record
(solid) or likely (dashed). Likely means the airline has at least three of the
type and usually flies it that far. An airline with only larger aircraft is
taken to use them on its short routes too.

- The nearest usual distance comes from the type's US passenger flights, or its
  kind's when that is shorter, because long-range types mostly cross oceans in
  the US records.
- Where records name the aircraft on a route, no others are guessed.
- A leg with no airline base at either end is the tail of a longer flight, so
  nothing is guessed there.
- Freight aircraft are marked as cargo where that is known.

## Data

Three text files bundled in `src/main/data/routes`, about 1.3 MB, built by
`scripts/build-routes.js`. Nothing is asked of the network.

- Virtual Radar Server standing data (CC0): routes, airline names, fleets, and
  each type's engine and size class.
- US DOT T-100 segments (public domain): types seen on routes touching the US,
  and how far each is flown.

## Known limits

- Outside the US, routes are kept by volunteers and some are out of date.
- US routes that nobody reports are dropped, and elsewhere so is an airline with
  no registered aircraft. A few live airlines go with them.
- Routes are only as fresh as the release.
- No schedules, flight numbers or flight plans.
