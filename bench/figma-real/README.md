# Layouts measured by Figma

`designs/` holds sample designs laid out by our own auto layout model. The files here hold the same six screens laid out **by Figma**, plus a seventh (`overview`) that uses things only Figma has: a component instance, a group, a one-sided border, a gradient, layer opacity, Title Case and percentage letter spacing.

How they were made (22 Dec 2026):
1. The screens were built as native auto layout frames in a Figma design file through the Figma Plugin API, from the same specs as `designs/` ("Include strokes in layout" off).
2. Each layer's position, size and properties were read back with the Plugin API and written under the field names of Figma's REST API. Values equal to a documented default are left out, as the REST API does.
3. Every field name and enum value was checked against Figma's published schema (`@figma/rest-api-spec` 0.47.0).

So the geometry and the text widths are Figma's. The JSON wrapper is ours: these are **not** responses from `GET /v1/files/:key/nodes`, and the designs are our samples, not another designer's file.

Run the benchmark against them with `node bench/run-benchmark.mjs --designs figma-real`.
