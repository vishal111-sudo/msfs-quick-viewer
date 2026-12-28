# New look: design

Status: approved and built.

## Intent

The owner opens the app to browse and find something to fly, not to look up a
known aircraft. Today's screen makes that hard: too much text, too much
scrolling, filters always open. Photos are the part that works.

This is the first of three releases:

1. **New look** (this document)
2. **Fly**: suggests an aircraft and a real route between owned airports
3. **Weather moods**: clear skies, heavy rain, bumpy, and so on

Fly and Weather get their own designs. Notes that must not be lost are at the
end.

## Goals

- Photos lead. A card carries a photo, a name, and Yoke or Stick.
- One card per aircraft family, with every version inside it.
- Far less scrolling. In a test library, 268 cards become 143.
- It looks and behaves like a Windows 11 app.

## Not goals

- No Fly screen, routes, weather or favorites in this release. No empty
  placeholders for them either.
- No change to how packages are scanned, named or matched to photos.

## What would make this a failure

- Something the app can do today becomes impossible to find.
- An aircraft vanishes inside a group and cannot be found by its own name.
- A grouping rule that only works for the add-ons tested here.

## Approaches

**Library layout**

| Option | Trade-off |
|---|---|
| A. Shelves by category (**picked**) | Least text, best for browsing. Shows fewer at once. |
| B. Photo wall | Most at once, still a long scroll. |
| C. Showcase, one large photo | Striking, slow for a whole library. Kept in mind for Fly. |

**How wide a group is**

| Option | Trade-off |
|---|---|
| By model | 737-800 and 737 MAX 8 apart. More cards. |
| By family (**picked**) | One Boeing 737 card. Fewest cards, one more click to a version. |

## The window

- Our own title bar with the Windows minimise, maximise and close buttons and
  the search box in the middle.
- Navigation on the left: Aircraft, Scenery, and Settings at the bottom.
- Segoe UI Variable, rounded corners, the Windows accent color, and the soft
  Mica background. Dark, Light and Match Windows all stay.
- Mica needs Windows 11 22H2. Anything older gets a plain solid background.
- Right-click menus on cards: open, open folder, set photo, set Yoke or Stick.
- The keyboard works throughout: arrows move along shelves, Enter opens, Esc
  goes back.

## Aircraft

- A shelf per category, most aircraft first. A shelf scrolls sideways and has
  "See all", which opens that category as a full grid.
- Across the top: All, Yoke, Stick, then Filter and Sort.
- Filter is a pop-out with today's groups. Active filters show as chips that
  can be removed.
- Searching or filtering replaces the shelves with one grid of results.
- Search looks inside groups. Typing "BCF" finds the 737-800BCF and shows that
  version, not only the Boeing 737 card.
- If versions in a card differ in Yoke or Stick, the card says "Mixed". A card
  appears under a filter when any version inside matches.

## An aircraft's page

A page with a Back button replaces the side panel.

- Large photo, family name, Yoke or Stick, number of versions and liveries.
- **Versions**: a row of photos, each with its developer. The first is
  selected. With only one version, this row is left out.
- **Liveries**: a photo row for the selected version. "See all" opens a grid.
  A livery without a picture shows its name on a plain tile.
- **Details and files**: folded. Holds the details table, packages, name
  correction, photo tools and the Yoke or Stick choice with its source. Rows
  with nothing to say are left out.

## Grouping rule

No add-on, developer or folder gets a rule of its own. In order:

1. The ICAO type designator, through a table of designators to families
   (B738, B38M and so on to Boeing 737).
2. For stock aircraft, the family in the app's stock list, since their files
   are encrypted.
3. A model name that is itself a designator, as Yoke or Stick already does.
4. Otherwise the aircraft stands alone, apart from versions that differ only
   in the brackets after the name.

A designator missing from the table groups with others of the same designator.
When unsure, leave apart: two cards for one aircraft is a smaller mistake than
two aircraft in one card.

## Scenery

- The same look. It opens on the map, with a switch to shelves by continent.
- An airport opens as a page like an aircraft does.
- Every present filter, and the stock airport layer, stays.

## Settings

A page of rows in the style of Windows Settings, holding everything it has now.

## Left to the builder

Component structure, exact sizes and motion, and whether existing controls are
restyled or replaced. Reduced-motion and high-contrast settings are respected.

## How it is checked

- Tests first for grouping, search inside groups, Mixed, and filters.
- The whole library before and after: every aircraft is in exactly one card.
- The smoke test and UI checks are updated and still cover every present
  feature.
- Screenshots in dark and light, and at the smallest window size.

## Kept for the later releases

- **Routes:** Virtual Radar Server standing data, CC0, updated daily. It does
  not say which aircraft type flies a route, as far as is known; check.
  AirportMiles may, from published government traffic data, with sources
  credited. Coverage is unmeasured.
- **Small aircraft and warbirds:** short hops between owned airports, since
  airline routes do not suit them.
- **Weather:** Open-Meteo, suggested by the owner, for hourly forecasts at
  takeoff, en route and landing. Free for non-commercial use, needs credit.
  aviationweather.gov for current airport reports. "Bumpy" is an estimate.
- Aviation Edge and Flightradar24 need a paid key, which a public app cannot
  include.
- Suggestions should prefer the exact model for a route even though the
  library groups by family.
