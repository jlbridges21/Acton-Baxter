# Customer Center (customer dossier)

**Business purpose:** one read-only page per customer, so anyone can see the whole relationship without opening five systems.

|              |                                                        |
| ------------ | ------------------------------------------------------ |
| Route        | `/customers/lookup`                                    |
| Code         | `src/lib/dossier/assemble.ts`                          |
| Tables       | none of its own                                        |
| Also used by | Baxter's evidence registry (`customer_dossier` source) |

```mermaid
flowchart LR
  GHL["GoHighLevel<br/>contact · opportunities · conversations"] --> D["Dossier"]
  PEM["Matching PEM NEATs"] --> D
  PS["Project Setup runs + links<br/>(Drive folder, Slack channel)"] --> D
  MON["Process monitoring findings<br/>(admins only)"] --> D
  D --> UI["/customers/lookup"]
  D --> BAX["Baxter answers"]
```
