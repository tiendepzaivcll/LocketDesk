import { AuthModule } from "./modules/auth.ts";
import { ChatModule } from "./modules/chat.ts";
import { FriendsModule } from "./modules/friends.ts";
import { MomentsModule } from "./modules/moments.ts";
import { StorageModule } from "./modules/storage.ts";
import { UserModule } from "./modules/user.ts";
import { LocketCallableClient } from "./protocol/callable.ts";
import type { DeviceProfile, FirebaseAuthClientConfig } from "./protocol/device.ts";
import { FirestoreClient } from "./protocol/firestore.ts";
import { SessionManager } from "./session/manager.ts";
import { MemorySessionStore } from "./session/memory-store.ts";
import type { SessionStore } from "./session/types.ts";
import { FetchHttpTransport } from "./transport/fetch-transport.ts";
import type { HttpTransport } from "./transport/types.ts";

export interface LocketClientOptions {
  firebaseApiKey?: string;
  firebaseAuthConfig?: FirebaseAuthClientConfig;
  sessionStore?: SessionStore;
  transport?: HttpTransport;
  deviceProfile?: DeviceProfile;
  now?: () => number;
}

/**
 * Main entry point for the `@keepframe/core` SDK.
 */
export class LocketClient {
  public readonly transport: HttpTransport;
  public readonly session: SessionManager;
  public readonly callable: LocketCallableClient;
  public readonly firestore: FirestoreClient;
  public readonly auth: AuthModule;
  public readonly user: UserModule;
  public readonly friends: FriendsModule;
  public readonly moments: MomentsModule;
  public readonly storage: StorageModule;
  public readonly chat: ChatModule;

  constructor(options: LocketClientOptions = {}) {
    this.transport = options.transport ?? new FetchHttpTransport();
    const store = options.sessionStore ?? new MemorySessionStore();

    this.session = new SessionManager({
      store,
      transport: this.transport,
      ...(options.firebaseApiKey !== undefined ? { firebaseApiKey: options.firebaseApiKey } : {}),
      ...(options.firebaseAuthConfig !== undefined
        ? { firebaseAuthConfig: options.firebaseAuthConfig }
        : {}),
      ...(options.deviceProfile !== undefined ? { deviceProfile: options.deviceProfile } : {}),
      ...(options.now !== undefined ? { now: options.now } : {}),
    });

    this.callable = new LocketCallableClient(this.transport, this.session);
    this.firestore = new FirestoreClient(this.transport, this.session);
    this.auth = new AuthModule(
      this.transport,
      this.session,
      options.firebaseApiKey,
      options.firebaseAuthConfig,
    );
    this.storage = new StorageModule(this.transport, this.session);
    this.user = new UserModule(
      this.callable,
      this.transport,
      this.session,
      this.auth,
      this.storage,
    );
    this.friends = new FriendsModule(this.callable, this.firestore, this.session, this.user);
    this.moments = new MomentsModule(
      this.callable,
      this.firestore,
      this.session,
      this.friends,
      this.user,
    );
    this.chat = new ChatModule(this.callable, this.firestore, this.session, this.user);
  }
}
