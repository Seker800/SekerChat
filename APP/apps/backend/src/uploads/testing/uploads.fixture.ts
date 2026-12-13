import { UploadsService } from '../uploads.service';

type Dependencies = ConstructorParameters<typeof UploadsService>;
type Stub<T> = Partial<Record<keyof T, unknown>>;

// Keep incomplete test doubles at the test boundary. Production dependencies remain required.
export function makeUploadsService(stubs: {
  prisma: Stub<Dependencies[0]>;
  files?: Stub<Dependencies[1]>;
  artifacts?: Stub<Dependencies[2]>;
  artifactStorage?: Stub<Dependencies[3]>;
  workflow?: Stub<Dependencies[4]>;
  config?: Stub<Dependencies[5]>;
  permissions?: Stub<Dependencies[6]>;
  subscriptionStorage?: Stub<Dependencies[7]>;
  albumStorage?: Stub<Dependencies[8]>;
  albumVideo?: Stub<Dependencies[9]>;
  drive?: Stub<Dependencies[10]>;
  driveStorage?: Stub<Dependencies[11]>;
  quota?: Stub<Dependencies[12]>;
}) {
  return new UploadsService(
    (stubs.prisma ?? {}) as Dependencies[0],
    (stubs.files ?? {}) as Dependencies[1],
    (stubs.artifacts ?? {}) as Dependencies[2],
    (stubs.artifactStorage ?? {}) as Dependencies[3],
    (stubs.workflow ?? {}) as Dependencies[4],
    (stubs.config ?? {}) as Dependencies[5],
    (stubs.permissions ?? {}) as Dependencies[6],
    (stubs.subscriptionStorage ?? {}) as Dependencies[7],
    (stubs.albumStorage ?? {}) as Dependencies[8],
    (stubs.albumVideo ?? {}) as Dependencies[9],
    (stubs.drive ?? {}) as Dependencies[10],
    (stubs.driveStorage ?? {}) as Dependencies[11],
    (stubs.quota ?? {}) as Dependencies[12],
  );
}
