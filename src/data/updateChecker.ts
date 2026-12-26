export const CURRENT_APP_VERSION = '0.1.0';
export const RELEASES_PAGE_URL = 'https://github.com/eect13/varead/releases/latest';
const RELEASES_API_URL = 'https://api.github.com/repos/eect13/varead/releases/latest';

export type UpdateCheckResult =
  | {
      status: 'up-to-date';
      currentVersion: string;
      latestVersion: string;
      releaseUrl: string;
    }
  | {
      status: 'update-available';
      currentVersion: string;
      latestVersion: string;
      releaseUrl: string;
    }
  | {
      status: 'error';
      currentVersion: string;
      message: string;
    };

function parseSemverCore(raw: string): [number, number, number] {
  const cleaned = raw.trim().replace(/^v/i, '').split('-')[0].split('+')[0];
  const parts = cleaned.split('.').map((p) => {
    const n = Number.parseInt(p, 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  });
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

/**
 * Compares two semver strings (`a` vs `b`), ignoring optional leading `v` and pre-release/build tags.
 * Returns `1` if `a > b`, `-1` if `a < b`, or `0` if equal.
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemverCore(a);
  const pb = parseSemverCore(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i] > pb[i]) return 1;
    if (pa[i] < pb[i]) return -1;
  }
  return 0;
}

export async function checkForVareadUpdate(
  currentVersion: string = CURRENT_APP_VERSION
): Promise<UpdateCheckResult> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(RELEASES_API_URL, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        status: 'error',
        currentVersion,
        message: `GitHub returned HTTP ${res.status}`,
      };
    }
    const data = (await res.json()) as { tag_name?: string; html_url?: string };
    const latestRaw = (data.tag_name ?? '').trim();
    if (!latestRaw) {
      return {
        status: 'error',
        currentVersion,
        message: 'No release version tag found',
      };
    }
    const latestVersion = latestRaw.replace(/^v/i, '');
    const releaseUrl = data.html_url || RELEASES_PAGE_URL;
    if (compareSemver(latestVersion, currentVersion) > 0) {
      return {
        status: 'update-available',
        currentVersion,
        latestVersion,
        releaseUrl,
      };
    }
    return {
      status: 'up-to-date',
      currentVersion,
      latestVersion,
      releaseUrl,
    };
  } catch (err) {
    const aborted = err instanceof DOMException && err.name === 'AbortError';
    return {
      status: 'error',
      currentVersion,
      message: aborted ? 'Update check timed out' : 'Offline — could not reach GitHub',
    };
  } finally {
    window.clearTimeout(timer);
  }
}
