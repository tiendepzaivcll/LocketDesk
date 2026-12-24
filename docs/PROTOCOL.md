# Protocol & Backend Integration Notes

This document summarizes the five backend service layers that `@keepframe/core` communicates with directly from the client. Keepframe does **not** use any proxy or intermediary server.

## 1. Five Backend Layers

| Layer | Responsibility | Key Modules in `@keepframe/core` |
| --- | --- | --- |
| **1. Firebase Identity Toolkit & Secure Token** | Email/password login, phone verification / OTP exchange, and automatic ID token refresh (`securetoken.googleapis.com`) | `modules/auth.ts`, `http/client.ts` |
| **2. Cloud Functions API (`api.locketcamera.com`)** | Moment feed queries, reactions, friend lookup, Rollcall recap, profile lookup, and post creation triggers | `modules/feed.ts`, `modules/friends.ts`, `modules/rollcall.ts` |
| **3. Named Cloud Firestore (`locket/history`)** | Cursor-paginated historical moment archive (`30` items per page) and per-user moment filtering | `modules/firestore.ts` |
| **4. Google Cloud Storage (Resumable Uploads)** | Direct photo & `< 6 MB` video upload pipeline with overlay metadata attachment | `modules/media.ts` |
| **5. Real-Time Messaging / Chat Layer** | Conversation list, message history pagination, replies tied to moments, and live updates | `modules/chat.ts` |

## 2. Authentication & Session Lifecycle

- Requests carry the user's short-lived Firebase `idToken` (`Authorization: Bearer <idToken>`).
- When a token approaches expiry (or receives HTTP `401` on an auth-protected endpoint), `@keepframe/core` transparently refreshes it using the stored `refreshToken` via Firebase Secure Token API.
- Desktop sessions are persisted locally inside the user's OS profile directory (`%APPDATA%\com.keepframe.desktop\session.json`).

## 3. Feed & Historical Pagination

- Initial load fetches the latest feed slice and hydrates author metadata from the friend directory.
- Infinite scroll paginates through the named Firestore database `locket/history` in 30-item batches using cursor timestamps, enabling deep scrolling through historical moments without redundant network payloads.
- Own moments are surfaced via the `"Của tôi"` filter and support safe 2-step deletion.

## 4. Rollcall Resilience

Weekly Rollcall endpoints can occasionally return transient `5xx` or `429` responses or reject out-of-range weeks. Keepframe hardens Rollcall in `modules/rollcall.ts` and `RollcallView.tsx`:

- **Strict ISO Week Bounds**: Navigation is locked to valid historical weeks up to the current ISO week (preventing requests for future dates).
- **Single-Flight Deduplication**: Concurrent requests for the same week share one in-flight promise.
- **Local Response Cache**: Recently fetched weeks are served from memory/cache before hitting the network.
- **Exponential Backoff**: Transient `429` / `5xx` errors automatically retry with bounded jittered backoff.

## 5. Server-Enforced Boundaries (Firebase App Check)

Certain write/discovery endpoints (such as `sendFriendRequest` and `getFriendRecommendations`) enforce mobile-device **Firebase App Check** attestation on the server and return `401 Unauthenticated` to non-mobile desktop clients.

Keepframe **intentionally respects** this server boundary — it does not spoof device attestation or bypass App Check. Instead, the UI maps these responses to clear, user-friendly guidance and provides a 1-click personal invite-link copy fallback.

## 6. Clean-Room Notice

- Keepframe ships **zero** embedded Firebase API keys or credentials.
- Users supply their own Firebase client API key at runtime (see [`SETUP_API_KEY.md`](./SETUP_API_KEY.md)).
