---
'archprint': patch
---

`check` no longer stops with a git error on a case-insensitive disk, such as the macOS default, when the base commit has files or folders whose paths differ only in case, such as `Card.module.css` and `card.module.css`. Only one of them can exist on such a disk, and `check` now reads the base as `git checkout` leaves it there.
