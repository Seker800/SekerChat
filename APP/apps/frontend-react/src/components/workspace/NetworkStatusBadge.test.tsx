import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchApi } from '../../lib/api-core';
import {
  NETWORK_STATUS_REFRESH_MS,
  NetworkStatusBadge,
  NetworkStatusProvider,
  describeNetworkLocation,
  type NetworkStatus,
} from './NetworkStatusBadge';

vi.mock('../../lib/api-core', () => ({ apiBaseUrl: '/api', fetchApi: vi.fn() }));

const overseas: NetworkStatus = {
  ip: '85.159.93.146',
  country: 'GB',
  countryName: 'United Kingdom',
  province: 'England',
  city: 'London',
  isp: null,
  showWarning: true,
};

const local: NetworkStatus = {
  ip: '61.179.126.147',
  country: 'CN',
  countryName: '中国',
  province: '山东省',
  city: '济南市',
  isp: '联通',
  showWarning: false,
};

function renderBadge() {
  return render(
    <NetworkStatusProvider>
      <NetworkStatusBadge />
    </NetworkStatusProvider>,
  );
}

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
}

describe('network status badge', () => {
  beforeEach(() => {
    vi.mocked(fetchApi).mockReset();
    setVisibility('visible');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('pins the IP and its location for a non-Shandong exit', async () => {
    vi.mocked(fetchApi).mockResolvedValue(Response.json(overseas));
    renderBadge();
    const badge = await screen.findByRole('status', { name: '网络出口' });
    expect(badge).toHaveTextContent('85.159.93.146');
    expect(badge).toHaveTextContent('英国');
    expect(badge).toHaveTextContent('London');
    expect(fetchApi).toHaveBeenCalledOnce();
  });

  it('stays hidden inside Shandong', async () => {
    vi.mocked(fetchApi).mockResolvedValue(Response.json(local));
    renderBadge();
    await waitFor(() => expect(fetchApi).toHaveBeenCalledOnce());
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it.each(['rejected', 'http', 'invalid-json'] as const)(
    'silently tolerates %s failures',
    async (failure) => {
      vi.mocked(fetchApi).mockImplementation(async () => {
        if (failure === 'rejected') throw new Error('offline');
        return failure === 'http' ? new Response('', { status: 503 }) : new Response('bad json');
      });
      renderBadge();
      await waitFor(() => expect(fetchApi).toHaveBeenCalledOnce());
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    },
  );

  it('refreshes on its own every half hour', async () => {
    vi.useFakeTimers();
    vi.mocked(fetchApi).mockResolvedValue(Response.json(overseas));
    renderBadge();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(fetchApi).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(NETWORK_STATUS_REFRESH_MS);
    });
    expect(fetchApi).toHaveBeenCalledTimes(2);
  });

  it('skips the scheduled refresh while the page is hidden', async () => {
    vi.useFakeTimers();
    setVisibility('hidden');
    vi.mocked(fetchApi).mockResolvedValue(Response.json(overseas));
    renderBadge();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(NETWORK_STATUS_REFRESH_MS * 2);
    });
    expect(fetchApi).toHaveBeenCalledTimes(1);
  });

  it('keeps the last reading when a later refresh fails', async () => {
    vi.useFakeTimers();
    vi.mocked(fetchApi)
      .mockResolvedValueOnce(Response.json(overseas))
      .mockResolvedValueOnce(new Response('', { status: 503 }));
    renderBadge();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByRole('status')).toHaveTextContent('85.159.93.146');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(NETWORK_STATUS_REFRESH_MS);
    });
    expect(fetchApi).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('status')).toHaveTextContent('85.159.93.146');
  });
});

describe('describeNetworkLocation', () => {
  it('does not repeat an identical province and city', () => {
    expect(
      describeNetworkLocation({ ...local, province: '北京市', city: '北京市', showWarning: true }),
    ).toBe('北京市');
  });

  it('uses the localized country name overseas', () => {
    expect(describeNetworkLocation(overseas, 'zh-CN')).toBe('英国 London');
    expect(describeNetworkLocation(overseas, 'en')).toBe('United Kingdom London');
  });

  it('falls back to the localized unknown region for an unrecognized code', () => {
    expect(
      describeNetworkLocation({ ...overseas, country: 'ZZ', countryName: 'Unknown' }, 'zh-CN'),
    ).toBe('未知地区 London');
  });
});
