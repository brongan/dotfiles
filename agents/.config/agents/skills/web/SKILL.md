---
name: web
description: Server-rendered HTML, progressive enhancement, client boundaries, and styling conventions.
---

## Rendering & Templates
- Build server-rendered HTML pages with progressive enhancement so core flows work without JavaScript via plain HTML forms and links.
- Keep templates thin and composable for layout and display formatting only; compute domain logic, aggregations, and unit conversions on the server.
- Avoid client-side re-hydration overwriting server-rendered DOM, post-load API fetches for initial page data, and dual JSON/form branching in one handler.

## Client Scripts & Data
- Send typed semantic domain data from the server via safely escaped embedded payloads instead of ad hoc HTML attribute smuggling, raw script blocks, or duplicating display or unit logic on the client.
- Limit client scripts to interactive rendering and UI controls; avoid TypeScript `any` or `unknown`, unnecessary Node build toolchains or JS test runners, and custom pointer handlers that fight native browser scrolling or navigation.

## Routes, State & Styling
- Keep page identity and view filters in URLs instead of cookies or hidden client state; maintain one canonical route per page without legacy redirects or duplicate endpoints, and render error pages inside the shared site layout.
- Keep all styling in CSS stylesheets with no inline styles in HTML or server code, and control freshness with HTTP cache headers rather than ad hoc client cache-busting attributes.
