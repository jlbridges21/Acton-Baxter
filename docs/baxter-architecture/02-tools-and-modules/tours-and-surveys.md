# Tours (360°) and Surveys

## Tours

**Business purpose:** 360° virtual tours of finished ADUs built from panorama photos, with hotspots to move between rooms. Shareable publicly and embeddable on the website.

|         |                                                                                                                                                         |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Routes  | `/tours`, `/tours/[tourId]` (editor), `/tours/[tourId]/preview`; **public:** `/tour/[slug]`, `/embed/[slug]` (iframe, `frame-ancestors *`)              |
| Code    | `src/lib/tours/` (mostly server actions in `actions.ts`); viewer `@photo-sphere-viewer` (virtual-tour, markers, gyroscope, autorotate)                  |
| API     | `/api/tours/[slug]/image/[sceneId]` (public)                                                                                                            |
| Tables  | `tours` → `scenes` → `hotspots`                                                                                                                         |
| Bucket  | `tour-panoramas`                                                                                                                                        |
| Sharing | Public when `is_public`; read with anon key (`public-tour.ts`); embed snippet options in `embed-snippet.ts`. Tours can be tagged with a project number. |

## Surveys

**Business purpose:** internal surveys (e.g. employee feedback) shared by link.

|                |                                                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Routes         | `/surveys`, `/surveys/[id]/edit`, `/surveys/[id]/responses`; **public:** `/s/[token]`                                          |
| Code           | `src/lib/surveys/`                                                                                                             |
| APIs           | `/api/surveys/*` (9), `/api/public/surveys/[token]` (GET, responses POST)                                                      |
| Tables         | `surveys`, `survey_questions`, `survey_responses`, `survey_answers` (anon access revoked; public page goes through the server) |
| Question types | Star rating, text, dropdown, multi-select                                                                                      |
| Identity       | Anonymous, name optional, name required                                                                                        |
| Permissions    | Only creator or admin can edit/delete                                                                                          |
| Slack          | Share to Slack (`/api/surveys/slack`)                                                                                          |
| Export         | PDF, XLSX; analytics in `analytics.ts`                                                                                         |

Sam also has an HR surveys register (`ops_surveys`) — separate from this tool.
