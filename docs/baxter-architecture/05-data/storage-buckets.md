# Storage buckets (Supabase Storage)

| Bucket                  | Migration                | Access                   | Holds                                                   | Used by                                            |
| ----------------------- | ------------------------ | ------------------------ | ------------------------------------------------------- | -------------------------------------------------- |
| `branding-assets`       | 004                      | private                  | Company logo                                            | Branding                                           |
| `knowledge-uploads`     | 012                      | private                  | Uploaded knowledge files                                | Knowledge Center                                   |
| `receipt-photos`        | 044                      | private                  | Receipt photos                                          | Receipt Log                                        |
| `site-inspection-media` | 047 (049, 054, 055, 085) | team (RLS)               | Photos, video, PDFs; no size cap; tus resumable uploads | Site Inspections                                   |
| `inventory-order-files` | 059                      | team                     | Supplier order PDFs                                     | Inventory                                          |
| `tour-panoramas`        | 060                      | team / public via tour   | 360° panoramas                                          | Tours                                              |
| `ai-agent-avatars`      | 067                      | **public**, 2 MB, images | Agent avatars                                           | AI Workspace                                       |
| `ai-agent-knowledge`    | 067                      | private, 25 MB           | Agent knowledge docs                                    | AI Workspace                                       |
| `report-attachments`    | 070                      | private, 20 MB           | Files attached in Dexter chat                           | Reports                                            |
| `ops-documents`         | 071                      | private, 25 MB           | HR / ops documents                                      | Sam Operations                                     |
| `configurator-assets`   | 086                      | **public**, 50 MB        | Model renderings, media                                 | Configurator (`/api/public/configurator/assets/*`) |

Bucket names are constants (`*_BUCKET`) in `src/lib/**`. No retention policy exists for inspection media.
