# Configurator — rebuild of design.actonadu.com

**Business purpose:** the public "design your ADU" site. Customers pick a model and style, enter their location to see regional pricing, and request a quote that lands in GoHighLevel. Admins manage the catalog inside Baxter.

```mermaid
flowchart LR
  subgraph Admin["Admin (Baxter, admin-only)"]
    ED["/configurator<br/>models · styles · pricing · regions · media · settings"]
    DR[("configurator_documents<br/>single draft catalog")]
    PUB["/configurator/publish"]
    REL[("configurator_releases<br/>numbered, immutable")]
  end
  subgraph Public["Public — design.actonadu.com → /design"]
    V["Visitor browses models<br/>(prices hidden)"]
    LOC["Enters location → region<br/>+ signed token"]
    QT["Quote API (needs token)"]
    FORM["Embedded GHL forms<br/>(Cloudflare Turnstile)"]
  end
  ED --> DR --> PUB --> REL --> V --> LOC --> QT
  V --> FORM --> GHL[("GoHighLevel")]
  QT -. "CONFIGURATOR_GHL_SYNC<br/>cfg_* custom fields" .-> GHL
```

|              |                                                                                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Admin routes | `/configurator`, `/models`, `/models/new`, `/models/[modelId]`, `/styles`, `/pricing`, `/regions`, `/media`, `/publish`, `/settings` (own admin shell) |
| Public route | `/design` (`?preview=draft` admin-only). On host `design.actonadu.com` middleware serves `/design` at `/`                                              |
| Public APIs  | `/api/public/configurator/*` (catalog, assets, location, quote, ghl-sync) — rate-limited, zod-validated                                                |
| Code         | `src/lib/configurator/`                                                                                                                                |
| Tables       | `configurator_documents`, `configurator_releases`, `configurator_assets` (migration 086)                                                               |
| Bucket       | `configurator-assets` (public, 50 MB)                                                                                                                  |
| Embeds       | GHL forms, Can I Build widget, optional Google Tag Manager (`CONFIGURATOR_GTM_ID`)                                                                     |
| Security     | Wider CSP; may be framed only by `*.actonadu.com`                                                                                                      |

**Status:** DNS not yet switched to Baxter; GHL write-back off by default; Circular Pro font files missing. Migration 086 + catalog import must be applied first ("Configurator is not set up yet" until then).

Deep docs: `docs/configurator/`.
