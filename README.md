# POTA Mate — shared edition

POTA Mate shows POTA spots, band conditions, a park map, worldwide callsign lookup, and a U.S. band plan. The Day and Night themes, KR4FTV artwork, and home-screen icons are included.

## Run on your computer

Install Node.js 24.5 or newer. From the extracted folder run:

```sh
npm ci
npm start
```

Open http://localhost:3000 on the computer running the server.

## Host for others

Deploy this folder at the root of its own HTTPS origin with a Node web-service host. Use Node 24, install with `npm ci`, and start with `npm start`. The app listens on the host-provided PORT (default 3000). Allow outbound HTTPS to api.pota.app, www.hamqsl.com, and www.arrl.org. Share the resulting HTTPS URL. On supported phones, use the browser’s Add to Home Screen action.

## Accounts and maps

Log in WRL opens World Radio League. Each visitor uses their own WRL browser session. A spot provides copyable details for entering a QSO there. The shared server has no WRL API integration. No WRL key is needed. Station links and display preferences live in the visitor’s browser.

The built-in map needs no credentials. To enable Google Maps, configure your deployment’s own website-restricted GOOGLE_MAPS_BROWSER_KEY for its HTTPS origin.

The bundled map data is licensed in public/world-license.txt.
