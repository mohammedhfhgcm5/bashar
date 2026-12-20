# UML diagrams

Source of truth: `apps/api/prisma/schema.prisma`, the role guards in `apps/api/src/**/*.controller.ts`
and the survey schemas in `packages/shared/src/repair.ts`.

| File | Diagram |
|---|---|
| `usecase.mjs` → `usecase.png`, `usecase.svg` | UML use case diagram (Arabic), drawn as SVG |
| `erd.mmd` → `erd.png` | Entity relationship diagram of the database |
| `survey.mmd` → `survey.png` | Logical model of the room survey and estimate stored in JSONB |
| `render.mjs` → `cost-flow.png` | Steps of the repair cost calculation |

Render all diagrams (needs Chrome; Mermaid loads from the jsDelivr CDN):

```bash
node docs/uml/render.mjs
```

The thesis (`docs/thesis/build_thesis_docx.py`) embeds the PNG files. Thesis screenshots come from
`node --env-file=apps/api/.env scripts/ui-smoke.mjs` against the running local app.
