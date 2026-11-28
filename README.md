# Holiday Train Atlas

A browser-only map of the Canadian CPKC Holiday Train itinerary for November
21 through December 20, 2026. The Canadian itinerary includes nine stops
in Maine and New York. No route geometry is interpolated between the stops.

- Official 2026 map: https://gis.cpkcr.com/holidaytrain/
- Official route features: https://gis.cpkcr.com/arcgis/rest/services/HolidayTrain/CPKC_Holiday_Train_Route/MapServer/1
- Official schedule: https://gis.cpkcr.com/arcgis/rest/directories/arcgisoutput/HolidayTrain/Canada_Holiday_Train_Route.pdf

The static package contains the route vertices and local event data.
The stop data was checked against the PDF, excluding one repeated PDF
pagination row for Josephburg. See scripts/prepare-data.py for preprocessing.
The red line uses the Canada attribute in the official route layer.
Calendar exports use local event offsets, including the 2026 Pacific Time
changes and Golden's permanent UTC-6.

Leaflet, OpenStreetMap and Natural Earth provide visualization and background
mapping. The event data ships with the site. Live street tiles require network
access, and a bundled low-detail Natural Earth layer covers tile failures.
Near me uses the browser location API after permission and computes distances
locally. Location is not sent to an application server.

Serve dist with any static web server.

The atlas opens on the route map. Desktop keeps a compact stop finder beside
it. On phones there are separate Map, Track train, and Stops views. The planner
starts with four shows and can expand the full list. Tracking shows the next
show first, with the full station board and feed status under Tracking details.
Fraunces is bundled locally under the SIL Open Font License in
dist/fonts/fraunces-OFL.txt.

Track train uses the same atlas theme and rail styling as the route planner,
with status markers and an interactive station board. The planner remains a separate view in the
same atlas. While tracking is visible, the site checks
the public CPKC stop feed every minute for shows marked complete. The map
highlights the most recent scheduled show marked complete and the next
scheduled show. These are venue pins, not GPS or estimates of train location.
The separate GPS service is not accessible to this site. The old live.html
link forwards to the main map in tracking mode.

Stop actions use ordinary same-tab Maps links and calendar downloads. The calendar
files in dist/calendar are generated from the official schedule and include
the converted UTC start and end times. Run node scripts/prepare-calendars.cjs
after replacing stops.json. Copy controls expose selectable text when the
clipboard or share sheet is unavailable.

## 20-pass release

1. Reduced the tour masthead on phones to leave more room for the map.
2. Placed the route first in both desktop layout and screen-reader order.
3. Added a persistent Map, Track train, and Stops bar on mobile.
4. Made mobile view changes immediate so a moving page cannot intercept the next tap.
5. Added an expanded map with an accessible close control and Escape.
6. Separated touch panning from ordinary page scrolling.
7. Grouped close pins into numbered, zoomable clusters at the national view.
8. Gave basemap and rail-layer failures their own messages without hiding stop pins.
9. Added one-tap Directions to map popups, preserving the Oshawa public entrance.
10. Improved Near me with a visible location dot, distance sorting, and a town-search fallback.
11. Ranked exact and familiar place names ahead of partial search results.
12. Added Today in each stop's own time zone with a next-date shortcut when empty.
13. Added saved stops with a local-only shortlist and a session fallback.
14. Added dates to search results and CPKC confirmations to the tracking list.
15. Clarified the stop sheet with a sticky close control and separate planning actions.
16. Made share links reopen the exact stop sheet and retained selectable copy fallbacks.
17. Added the exact Directions link to every calendar event.
18. Paused tracking polling in hidden tabs and refreshed on return when due.
19. Separated current schedule windows from confirmations and added Fit tracked stops.
20. Versioned the assets together and added regression tests for search, dates, saves, grouping,
    nearby results, tracking, directions, sharing, and calendar files.
