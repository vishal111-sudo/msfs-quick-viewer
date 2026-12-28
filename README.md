# MSFS Quick Viewer

A portable Windows app that shows every aircraft installed in Microsoft Flight
Simulator 2024 as photos on shelves, one shelf per category, with every version
of an aircraft on one card and its liveries a click away. **Fly** maps the
real airline routes from any airport you have.

![Aircraft on shelves](docs/screenshot-library.png)

## Running it

**[Download the latest release](https://github.com/vishal111-sudo/msfs-quick-viewer/releases/latest)**
and double-click the `.exe`. No installer, no admin rights, nothing to
configure. It finds your sim on its own.

The first launch shows which install it found and asks whether to fetch photos
for aircraft that have none on disk, before it reads or downloads anything.
Every launch after that goes straight to your aircraft.

From a source checkout, the built executable sits in the project root as
`MSFS-Quick-Viewer-<version>-portable.exe`.

The executable is not code-signed, so Windows SmartScreen shows *"Windows
protected your PC"* and hides the run button behind **More info > Run anyway**.
Some antivirus tools also flag unsigned Electron apps. Signing needs a paid
certificate.

## What it does on your machine

* **Reads** your MSFS packages folder and `%APPDATA%\Microsoft Flight Simulator 2024\`.
  It never writes to either, so it cannot change your sim install.
* **Writes** only to `%APPDATA%\MSFS Quick Viewer\`, for settings and cached
  photos. Delete that folder to reset the app.
* **Network**: fetches aircraft photos from Wikipedia or Wikimedia Commons,
  once per aircraft, only where no thumbnail exists on disk. For a stock
  aircraft it has no entry for, it looks the package's folder name up on
  Wikidata, once, and asks Wikidata what engines each stock aircraft has. With **Terrain** on, the
  scenery map fetches ground heights for the area you look at from an open data
  set on AWS, once per area. Set the photo source to **Off** in Settings and it makes no
  network requests at all. It sends nothing about you or your system.

## What it scans

Both editions are found automatically. Four locations are probed:

| | Steam | Microsoft Store / Game Pass |
|---|---|---|
| **MSFS 2024** | `%APPDATA%\Microsoft Flight Simulator 2024\` | `%LOCALAPPDATA%\Packages\Microsoft.Limitless_8wekyb3d8bbwe\LocalCache\` |
| **MSFS 2020** | `%APPDATA%\Microsoft Flight Simulator\` | `%LOCALAPPDATA%\Packages\Microsoft.FlightSimulator_8wekyb3d8bbwe\LocalCache\` |

Each holds a `UserCfg.opt` naming the real packages path, which is often on
another drive. Every install that resolves is scanned. If none resolve, the app
lists what it checked and offers a folder picker that accepts either your
Community folder or the folder above it.

Under each packages root it walks `Community`, `Community2024`, `Official*` and
`StreamedPackages`, reading `manifest.json` and the aircraft under
`SimObjects/Airplanes/`. Both the FS2024 layout (`common/config/aircraft.cfg`,
`presets/`, `liveries/`) and the FS2020 layout (`[FLTSIM.n]` blocks,
`texture.<suffix>/`) are handled.

**Only flyable aircraft are listed.** Anything flagged `isAirTraffic = 1` or
`isUserSelectable = 0` is dropped. Without that filter a typical install reports
about 2,700 "aircraft" instead of about 170.

## Browsing

Aircraft sit on shelves by category, the fullest first, and **See all** opens a
shelf as a grid. The switch at the top shows only what suits a **Yoke** or a
**Stick**. **Filter** holds everything else, and what is filtering shows as chips
you can remove one at a time.

A card is a family: every Boeing 737 you have, whoever made it, is one card that
says how many versions it holds. Families are keyed on ICAO type designators,
so a new add-on that declares its type joins the right one by itself. One that
declares none is matched by its model name, and stands alone if that says
nothing either. Search looks inside families and shows the version it found.

Opening a card gives its page: the photo, the versions, the liveries of the
chosen version, and **Details and files** folded away underneath. Right-click a
card to open its folder, set its photo, or set yoke or stick for it. Arrow keys
move between cards, Enter opens one, and Esc or the mouse's back button returns.

![An aircraft's page](docs/screenshot-aircraft.png)

## What counts as one aircraft

A version is an aircraft, not a package. Livery packs merge into the aircraft
they decorate, and its page lists every installed livery. Where one
folder holds several aircraft, the livery's `required_tags` are matched to the
`[Tags]` on the parts each preset is built from, as the sim does. A folder with
no `livery.cfg`, or one asking for a tag that no part carries, is shared texture
files rather than a livery, so it is not listed.

Add-ons that ship several aircraft in one folder are split by what actually
differs:

* **Equipment is a variant.** A 777-200ER with GE, PW or RR engines is one card
  with a variant count. Same for winglet and cabin options.
* **A role is a different aircraft.** MD-11 and MD-11F are two cards, as are
  the A300-600 Freighter and Passenger.
* **A different model is a different aircraft.** A319, A320, A321.

Identity comes from the ICAO type designator where the author declares one, and
from the model name with equipment words stripped where they do not. A preset
only earns its own card if it names a model, meaning it contains a digit.
Otherwise it is a fitting, not a model (SimWorks' Kodiak ships 24 such presets).

Names are cleaned for display, localisation tokens are resolved against the
package `.locPak`, and the default sort groups the same real aircraft together
whatever the source, so the stock 737 MAX sits next to iFly's. Aircraft
disabled in the Content Manager are badged as such.

## Artwork

Priority is always: a thumbnail you set yourself, then the add-on's own files on
disk, then a fetched photo. Nothing is downloaded for an aircraft that already
has a picture.

Stock aircraft in `StreamedPackages` are encrypted `.fsarchive` blobs with no
thumbnail on disk, so two things fill the gap: a catalog mapping stock slugs to
real aircraft names, and a photo source chosen in Settings.

* **Wikipedia article photo** (default). Curated, one per type.
* **Wikimedia Commons.** Larger, covers aircraft with no article. Shows the
  photographer credit.
* **Off.** No network requests.

Photos are fetched once in the background after a scan and cached to disk, so
every later launch is offline and instant. The header reports overall progress.

Where a match is wrong, the aircraft's details offer **Find a different photo**,
**Paste image** (Ctrl+V) and **Choose a picture...**. A thumbnail you set yourself
is never overwritten.

## Scenery

The Scenery tab lists every scenery add-on with its type, location, status and
developer. It reads the packages themselves, so it needs no list of known
developers and handles an add-on nobody anticipated. Folder names are never
read for facts: they are whatever the author typed.

* **Location** comes from the airport records in each package's `.bgl` files,
  which always carry coordinates. Those are looked up in a bundled database of
  the world's airports, which gives the airport's name, city, region and
  country, so scenery can be searched and filtered by any of them.
* **Codes.** A code stored in the package is shown as it is. Newer airports
  store none, so the code of the airport at those coordinates is shown, marked
  with `*`. If two airports are equally close, or none is, the airport is left
  without a code rather than guessed. An add-on that uses a code of its own
  invention keeps it, with the real airport's code beside it.
* **Type** comes from what a package contains: Airport, Landmarks and objects,
  Library, or Navigation data.
* **Status** is Enabled, Disabled or Not recorded. It comes from the sim's
  `Content.xml`. MSFS 2024 keeps that file in a profile folder and leaves an
  old copy behind, so the newest one is read. A package added since the sim
  last ran has no entry yet, and the app says so rather than assuming.

Overlaps are reported in three levels, and never as an instruction to remove
anything:

* **Possible conflict:** two developers' add-ons define the same airport and
  both are loaded. That can be a real clash, or one can be a patch for the
  other, and the files cannot show which.
* **Same developer:** often a deliberate pair.
* **Over a handcrafted stock airport:** normal, and only worth knowing. Shown in
  the package's page, with whether the stock version is switched off.

Each add-on airport also says what the sim shows there without it, and the
**Stock airport** filter sorts by it:

* **Handcrafted:** the sim ships a package of its own for that airport
  (`fs24-asobo-airport-kjfk-...`), matched by any code the airport goes by.
* **Generated:** no such package, so the sim builds the airport from its
  airport data.

That is read from the stock packages on this install, so it follows whatever
edition and updates you have.

Scenery opens on a world map, and **Photos** shows the same packages on shelves
by continent. Filters apply to both. Nearby airports merge into a numbered marker that zooms in when
clicked, and add-ons for the same airport open a list. Amber marks a possible
conflict. **Handcrafted stock airports** adds the sim's own handcrafted
airports as hollow markers, so you can see where the default scenery is
detailed. The map shows lakes, rivers,
state and country lines, and more names the closer you zoom. It is bundled, so
it works offline. Its data is from
[Natural Earth](https://www.naturalearthdata.com/) at 1:10 million, which is
public domain. Dashed lines are disputed borders. `node scripts/build-map.js
<folder>` rebuilds it from a fresh download.

**Terrain** colors the land by height and shades the mountains, and shows the
ground height in feet under your mouse. It is good for picking somewhere to fly,
not for navigation. Heights are fetched as you look around and kept on disk (up
to 200 MB), so an area you have seen works offline. They come from
[Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) by Mapzen, open
data with no key or account. Hover over the credit on the map for the full list of sources.

![Terrain](docs/screenshot-terrain.png)

![Scenery map](docs/screenshot-map.png)

Airport data is from [OurAirports](https://ourairports.com/data/), also public
domain. `node scripts/build-airports.js <folder>` rebuilds it from a fresh
download.

Stock scenery packages other than airports are not listed, and landmark or
city packs have no location because they contain no airport record.

## Fly

Pick one of your airports and see everywhere airlines fly from it. Yours means
add-on scenery and the sim's handcrafted airports, unless switched off. A
scenery page has the same thing under **Show routes**.

![Every route from Denver](docs/screenshot-fly.png)

Then narrow it:

* **Type:** wide-body, narrow-body, regional jet, turboprop or piston.
* **Aircraft:** 737, 777, 787 and so on, whether or not you have one.
* **Airline**, on top of either.
* **Only airports I have.** Without it, every destination shows and yours stand
  out.

Each menu offers only what still leads somewhere. Click a destination for the
airlines, their aircraft and the distance, and **Routes from here** to carry on
from there. Short hops by small airliners are in there too.

![One route](docs/screenshot-flight.png)

Once you choose a type or an aircraft, a solid line means US government records
list it on that route. A dashed line means likely: the airline flies the route,
has that aircraft, and the distance is usual for it. Outside the US there is no
public record of which aircraft flies what, so most lines there are dashed.

Everything is bundled, so Fly works offline and asks no one anything. Routes and
airline fleets come from
[Virtual Radar Server's standing data](https://github.com/vradarserver/standing-data)
(CC0), kept by volunteers, so some are out of date. Which types fly to, from and
within the US comes from the US Department of Transportation's T-100 records
(public domain), which are also used to drop US routes no longer flown. The
routes are as fresh as the release. To rebuild them:

```
node scripts/fetch-routes.js <folder>
node scripts/build-routes.js <folder>
```

It is for ideas, not flight planning: there are no schedules or flight plans.

## Look

It is built to look like a Windows 11 app: its own title bar with the search in
it, Segoe UI Variable, rounded corners, your Windows accent color, and Mica
behind the window. Windows 10 and the first Windows 11 cannot draw Mica and get
a solid background. Dark, light, or match Windows, chosen in Settings. An
accent too dark or too light to read is lightened or darkened until it is.

Ctrl+K opens a jump menu that goes straight to any aircraft, scenery package
or action, and `/` puts the cursor in the search box.

![Light theme](docs/screenshot-light.png)

The look only: no Microsoft or Flight Simulator logos, wordmarks or artwork
are used.

**MSFS Quick Viewer is an unofficial, independent tool. It is not affiliated
with, endorsed by, or connected to Microsoft or Asobo Studio. Microsoft Flight
Simulator is a trademark of Microsoft Corporation.**

## Accuracy

Everything that reads what the sim or the author declared (`manifest.json`,
`aircraft.cfg`, `livery.cfg`, `.locPak`, `Content.xml`, ICAO designators) works
for anyone.

Developer prefixes are learned at scan time rather than listed, because a list
is only ever right for the library it was written against and cannot know
about a studio that ships its first aircraft tomorrow. Four rules, strongest
first: the `<vendor>-aircraft-<model>` folder convention; a folder prefix that
echoes the package's declared `creator`, which catches abbreviations like
`mscarenado-` for Carenado; a prefix one creator uses across several packages,
which catches abbreviations that resemble nothing in the studio's name; and
finally, dropping the leading segment of an airframe folder outright, which
needs no vocabulary at all and is what handles a studio tag the package folder
never mentions. Only sim-internal forms are hard-coded, since those have no
manifest to read.

Stock aircraft are the exception to reading the files. The sim encrypts them,
so the package's folder name is nearly the only fact on disk. A package counts
as an aircraft when that name says so, or when it leaves a folder under
`SimObjects/Airplanes` readable, which is how a package named only for its type
(`fs24-msfsffx-c750`, the Citation X) is found. A written catalog names the ones
that existed when it was made. Anything newer is looked up on Wikidata in the
background after a scan, so a sim update's new aircraft get a name, maker and
category without a new version of this app. A search is not a fact: measured
on 148 stock aircraft, a plain search was wrong one time in seven. So the
catalog always wins, a match has to pass checks that reject most wrong ones
(a model designation in the folder name must appear in the match's own
names), and whatever is accepted is marked **Named by search** on the
aircraft and listed in Settings.

Any stock aircraft's name can be put right by hand: **Wrong name?** in its
details searches Wikidata and lets you pick the aircraft, or takes a name you
type. That wins over the catalog and the search, is kept on this computer
only, and **Undo** puts the app's own name back.

Paint for a stock aircraft finds it through the SimObjects folder its package
leaves readable (`asobo_c208b` inside `fs24-asobo-aircraft-208b-grand-caravan-ex`),
which is the same folder an add-on livery's `base_container` names. Name
matching is only the fallback for packages that keep even that encrypted.

A stock aircraft's engine comes from Wikidata's "powered by" statement where
one exists, otherwise from its category where the category names the engine
(a Piston aircraft has a piston engine), otherwise it stays Unknown. The
aircraft's details say which. Add-ons always use what their own files state,
including the flight model's `engines.cfg` when no descriptive field is
filled in.

Each aircraft says whether it is flown with a **Yoke** or a **Stick**, on its
card and in the switch at the top, for anyone who has both and wants the right one on the
desk. A sidestick and a Cirrus side yoke count as a stick; the aircraft's
details say which it is. A family whose versions differ says Mixed. The answer comes from a list keyed on ICAO type designators,
with stock aircraft listed by package. An add-on whose type is not listed has
its cockpit files read. A type nobody has confirmed shows as Unknown, and any
answer can be changed there.

Three things are curated word lists tuned against one library, and will have
gaps: equipment vs role words, category keywords, and the stock aircraft
catalog. A gap costs a worse name or a broader category, never a crash.

**Settings > Scan diagnostics** reports where the app had to guess for your
install: tags learned, stock aircraft missing from the catalog, aircraft it
could not categorise. That output is the useful thing to include in a bug
report.

## Categories

Airliner, Business Jet, Cargo, Turboprop, Piston, Glider, Helicopter, Military,
Vintage, Ultralight, Other. Derived from `ui_typerole`, `Category`,
`icao_engine_type`, `icao_WTC` and the name. Filters for engine, size,
source and developer cut across the same set.

## Building

```bash
npm install
npm start          # build the UI, then run from source
npm test           # scanner and UI-logic tests, no sim needed
npm run dist       # build the portable exe into the project root
```

The UI is React, built by Vite from `ui/` into `src/renderer/`, which is
generated and not committed. Everything is bundled into the build, so the
shipped app has no loose `node_modules`. Each kind of component comes from
the library that does it best:

* [shadcn/ui](https://ui.shadcn.com) on [Base UI](https://base-ui.com) for
  buttons, selects, toggles, checkboxes and dialogs. Its code is copied into
  `ui/components/ui`, so it can be read and changed.
* [Sonner](https://sonner.emilkowal.ski) for toasts.
* [cmdk](https://cmdk.paco.me) for the jump menu (Ctrl+K).
* One [Magic UI](https://magicui.design) piece, the beam on the welcome
  screen.

Colour, type and corner radius are set in `ui/theme.css` and every component
reads them, so that one file decides how the app looks.

Shipping a version:

```bash
npm version patch
npm run dist
gh release create v$(node -p "require('./package.json').version") MSFS-Quick-Viewer-*-portable.exe --generate-notes
```

The executable is not committed. A 96 MB binary per build would live in git
history forever, so it belongs on the release page.

Developer probes run against your real install. The ones that open the app
use a temporary copy of your profile, so they never change your settings.
Build the UI first (`npm run build:ui`) for the `electron` ones.

```bash
node scripts/probe-scan.js                # full scan: counts, categories, developers
node scripts/probe.js <packageName>       # detail for one package
npx electron scripts/smoke.js             # boot, screenshot, report console errors
npx electron scripts/ui-checks.js         # shelves, search, keyboard, map layer, naming and controls by hand
npx electron scripts/fly-checks.js        # Fly: from an airport, narrowed, onward and back
npx electron scripts/probe-first-run.js   # a new user's first launch, on a timeline
npx electron scripts/inspect.js           # contrast in both themes, fails below WCAG AA
npx electron scripts/screenshots.js       # regenerate the README screenshots
```

Every screenshot these write is redacted first: drive letters become `C:` and
any Windows username becomes `Pilot`.

## Layout

```
src/main/
  main.js               window, IPC, the msfsart:// image protocol
  preload.js            the only surface the renderer can reach
  scanner.js            walks every install, merges packages into aircraft
  roots.js              locates sim installs from UserCfg.opt
  contentxml.js         enabled/disabled state
  art.js                photo lookup, disk cache, user overrides
  store.js              atomic JSON settings
  scenery.js            scenery packages: type, location, overlaps
  identify.js           names stock aircraft the catalog lacks, by search
  corrections.js        stock aircraft names set by hand
  stockengines.js       what powers a stock aircraft
  families.js           which family card an aircraft goes on
  window-look.js        Mica and the window buttons
  parsers/              cfg, locpak, package, streamed, taxonomy, bgl,
                        registration
  airports.js           airport lookup by position and by code
  data/airports.tsv     the world's airports (generated)
  fly.js                the routes from an airport, and which aircraft fly them
  flydesk.js            Fly's answers for the library as scanned
  routes.js             reads the bundled routes
  data/routes/          airline routes and fleets (generated)
  data/aircraft-catalog.js
ui/
  components/           App, TitleBar, NavRail, Library, Shelf, FamilyCard,
                        AircraftPage, SceneryPage, FlyScreen, RouteMap, ...
  lib/routes.mjs        Fly's filters and the line a route takes (tested)
  lib/families.mjs      family cards and shelves (tested)
  lib/accent.mjs        the Windows accent, kept readable (tested)
  lib/filters.mjs       filtering, facet counts, sorting (tested)
  lib/format.mjs        labels and estimates (tested)
  lib/map.mjs           map projection, zoom, marker grouping (tested)
  lib/basemap.mjs       the drawn map's data and label placing (tested)
  lib/terrain.mjs       heights to colors and shading (tested)
  data/basemap.json     lakes, rivers, borders and names (generated)
  lib/art.js            photo store and background sweep
  components/ui/        shadcn/ui components and the app's wrappers on them
  theme.css             the look: colour, type, radius
  app.css               layout
src/renderer/           built from ui/ (generated)
test/                   scanner, scenery, map, route and UI-logic tests
```

The renderer runs with `contextIsolation` on, `nodeIntegration` off, and a CSP
that allows no remote content and no script but the app's own. One relaxation:
`style-src-attr 'unsafe-inline'`, because the component libraries set inline
`style` attributes (a progress bar's width, a popup's position) and render
broken without it. Inline `<style>` blocks stay blocked: libraries that would
add one at runtime have that switched off at build time and their CSS loaded
as a file instead. Images are served through a custom
`msfsart://` scheme that only reads from the scanned package roots and the
app's own cache directory. Fetched images are stored locally, never hotlinked.
