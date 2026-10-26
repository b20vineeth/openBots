# BRAND-01: Licensing & Third-Party Attribution Policy

**Repository:** `D:\app\proj\opencode-dev`  
**Date:** 2026-10-26  

---

## 1. Legal Requirements Under the MIT License

The OpenCode codebase was released under the standard MIT License:
```text
Copyright (c) 2025 opencode

Permission is hereby granted, free of charge, to any person obtaining a copy...
The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.
```

### Strict Rule:
**Under no circumstances should the original copyright notice in the root `LICENSE` file or in inherited file headers be erased.** Doing so would constitute a violation of the upstream MIT license.

---

## 2. Policy for OpenBots Rebranding

### 2.1 Root `LICENSE` File
Preserve the original copyright while appending the OpenBots copyright declaration:
```text
MIT License

Copyright (c) 2025 opencode
Copyright (c) 2026 OpenBots Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy...
```

### 2.2 Third-Party Vendored Components & Notices
The following files contain explicit third-party upstream attributions and **MUST NOT** be renamed or modified:
1. `packages/plugins/figma/skills/NOTICE.md` - Figma Codex distribution notice.
2. `script/oxlint/anti-slop/UPSTREAM.md` & `script/oxlint/anti-slop/vendor/eslint-stylistic/UPSTREAM.md` - ESLint Stylistic / OpenJS Foundation license.
3. `services/changelog/README.md` - IBM Plex font SIL Open Font License notice.
4. `packages/codemode/test/test262/README.md` - Test262 test suite license notice.

### 2.3 Distinction: Active Application Branding vs Historical Attribution
- **Active Branding:** Visible UI screens, user notifications, window titles, CLI banner text, application store entries, documentation site titles -> **Must be OpenBots / OpenBots Editor**.
- **Historical Attribution:** Copyright headers, dependency author credits, upstream fork mentions, license text -> **Must retain upstream OpenCode notice**.
