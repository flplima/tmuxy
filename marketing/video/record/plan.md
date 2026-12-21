# plan: due dates

- [x] fix the off-by-one
- [ ] store a due date

```mermaid
flowchart LR
  add[add todo] --> late{late?}
  late -- no --> list[show in list]
```
