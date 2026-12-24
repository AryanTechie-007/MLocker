# Contributing to Media Locker

Thank you for helping improve Media Locker (MLocker)!

## Local Development
1. Install Node.js 20+ and dependencies:
   ```bash
   npm install
   npx prisma generate
   npm run dev
   ```
2. For Android (`android/`), open in Android Studio or build with JDK 17/21 and Android SDK 35:
   ```bash
   cd android && ./gradlew testDebugUnitTest assembleDebug
   ```

## Quality Gates Before Opening a PR
- `npx tsc --noEmit` — zero TypeScript errors
- `npm run lint` — zero ESLint violations
- `npm test` — all unit/API/security tests passing
- `npm run build` — production build succeeds

## Architecture & Security Rules
- Keep pure business logic in `src/lib/domain/` with zero Next.js or Electron imports.
- Validate all API inputs and IPC arguments with Zod.
- Every user-data query/mutation must scope strictly by `userId` (`401` on unauthenticated calls).
- Never commit `.db`, `.env`, API keys, or keystores.
- See [AGENTS.md](AGENTS.md) for full guidelines.
