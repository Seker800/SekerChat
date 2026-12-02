import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { getNetworkStatus } from './network-status';

test('resolves province, city and carrier for a local Chinese address', () => {
  for (const ip of ['61.179.126.147', '::ffff:61.179.126.147']) {
    const status = getNetworkStatus(ip);
    assert.equal(status.country, 'CN', ip);
    assert.equal(status.province, '山东省', ip);
    assert.equal(status.city, '济南市', ip);
    assert.equal(status.ip, '61.179.126.147', ip);
    assert.equal(status.showWarning, false, ip);
  }
});

test('warns for overseas, Hong Kong and other Chinese provinces alike', () => {
  const uk = getNetworkStatus('85.159.93.146');
  assert.equal(uk.country, 'GB');
  assert.equal(uk.city, 'London');
  assert.equal(uk.ip, '85.159.93.146');
  assert.equal(uk.showWarning, true);

  const jiangsu = getNetworkStatus('114.114.114.114');
  assert.equal(jiangsu.country, 'CN');
  assert.equal(jiangsu.province, '江苏省');
  assert.equal(jiangsu.showWarning, true);

  const hongKong = getNetworkStatus('43.198.210.60');
  assert.equal(hongKong.province, '香港特别行政区');
  assert.equal(hongKong.showWarning, true);

  for (const ip of ['8.8.8.8', '2001:4860:4860::8888']) {
    assert.equal(getNetworkStatus(ip).showWarning, true, ip);
  }
});

test('private, special-purpose, invalid and unknown addresses never warn', () => {
  for (const ip of [
    undefined,
    '',
    'invalid',
    '127.0.0.1',
    '10.1.2.3',
    '172.20.0.1',
    '192.168.1.1',
    '100.64.0.1',
    '169.254.0.1',
    '192.0.2.1',
    '::1',
    'fc00::1',
    'fe80::1',
    '2001:db8::1',
    '::ffff:192.168.1.1',
    '224.0.0.1',
  ]) {
    const status = getNetworkStatus(ip);
    assert.equal(status.showWarning, false, String(ip));
    assert.equal(status.country, null, String(ip));
  }
});
