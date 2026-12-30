import { useEffect, useState } from 'react';
import { apiBaseUrl, fetchApi, parseResponse } from '../../lib/api-core';
import { AdminSection } from './AdminSection';
import styles from './AdminPage.module.css';
import css from './McpAccessSection.module.css';

const scopes: Record<string, string> = {
  allGroups: '读取有权查看的未加入频道',
  notes: '读取本人频道备注',
  files: '读取频道附件和产出内容',
  handoffs: '读取已有网盘交接文档',
};
const kinds: Record<string, string> = {
  message: '发送消息',
  state: '修改状态',
  handoff: '保存交接',
  note: '新增备注',
  complete: '更新备注',
};
const statuses: Record<string, string> = {
  running: '执行中',
  done: '完成',
  cancelled: '已取消',
  expired: '已过期',
  rejected: '已拒绝',
  check_required: '请人工核对，勿重复执行',
};
interface AccessList {
  grants: { id: string; name: string; expiresAt: string; scopes: string[] }[];
  recent: {
    id: string;
    grant: { name: string };
    kind: string;
    status: string;
    updatedAt: string;
    groupId: string | null;
    resultId: string | null;
  }[];
}
async function api<T>(path = '', method = 'GET', body?: unknown) {
  const response = await fetchApi(apiBaseUrl + '/mcp-access' + path, {
    method,
    ...(body
      ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {}),
  });
  return parseResponse<T>(response);
}
const date = (iso: string) => new Date(iso).toLocaleString('zh-CN');

export function McpAccessSection() {
  const [data, setData] = useState<AccessList>();
  const [name, setName] = useState('');
  const [days, setDays] = useState(30);
  const [enabled, setEnabled] = useState<string[]>([]);
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  async function refresh(action?: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action?.();
      setData(await api<AccessList>());
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败，请刷新后核对。');
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  function issue() {
    void refresh(async () => {
      const result = await api<{ token: string }>('', 'POST', {
        name: name.trim(),
        days,
        scopes: enabled,
      });
      setSecret(result.token);
      setEnabled([]);
      setName('');
    });
  }
  return (
    <AdminSection
      title="MCP 接入"
      layout="settings"
      description="每台设备单独创建凭据。默认只读已加入的可见频道，不含私聊和隐藏服务器。"
      actions={
        <button className={styles.buttonSecondary} disabled={busy} onClick={() => void refresh()}>
          刷新
        </button>
      }
    >
      <div className={css.panel}>
        <code>{apiBaseUrl}/mcp</code>
        <p className={styles.fieldHint}>
          使用 Streamable HTTP 连接，认证方式选
          Bearer。只授权可信客户端，读取的内容可能发送给外部模型。
        </p>
        {error && (
          <p role="alert" className={styles.errorText}>
            {error}
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
        {secret ? (
          <div className={styles.fieldStack}>
            <strong>访问令牌仅显示一次，请立即保存</strong>
            <input
              className={styles.input}
              aria-label="访问令牌"
              value={secret}
              readOnly
              onFocus={(e) => e.target.select()}
            />
            <button className={styles.buttonSecondary} onClick={() => setSecret('')}>
              已保存，隐藏令牌
            </button>
          </div>
        ) : (
          <>
            <h4>新设备</h4>
            <div className={css.row}>
              <input
                className={styles.input}
                aria-label="设备名称"
                placeholder="设备名称，如公司 Mac"
                maxLength={60}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <select
                className={styles.select}
                aria-label="有效期"
                value={days}
                onChange={(e) => setDays(Number(e.target.value))}
              >
                {[1, 7, 30, 90].map((d) => (
                  <option value={d} key={d}>
                    {d} 天
                  </option>
                ))}
              </select>
            </div>
            <div className={css.options}>
              {Object.entries(scopes).map(([key, label]) => (
                <label key={key}>
                  <input
                    type="checkbox"
                    checked={enabled.includes(key)}
                    onChange={(e) =>
                      setEnabled(
                        e.target.checked ? [...enabled, key] : enabled.filter((v) => v !== key),
                      )
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
            <p className={styles.fieldHint}>
              所有凭据均为只读。勾选仅扩大读取范围，无法发消息、修改状态或保存资料。
            </p>
            <div>
              <button
                className={styles.button}
                disabled={!name.trim() || busy || !data}
                onClick={issue}
              >
                创建凭据
              </button>
            </div>
          </>
        )}
        {data && (
          <>
            <h4>有效凭据 · {data.grants.length}</h4>
            {!data.grants.length && <p className={styles.fieldHint}>暂无有效凭据</p>}
            {data.grants.map((g) => (
              <div key={g.id} className={css.row}>
                <div>
                  <strong>{g.name}</strong>
                  <p className={styles.fieldHint}>
                    {date(g.expiresAt)} 到期 ·{' '}
                    {g.scopes.map((s) => scopes[s]).join('、') || '只读已加入频道'}
                  </p>
                </div>
                <button
                  className={styles.buttonDanger}
                  disabled={busy}
                  onClick={() =>
                    void refresh(async () => {
                      await api('/' + g.id, 'DELETE');
                      setSecret('');
                      setNotice('已撤销凭据');
                    })
                  }
                >
                  撤销
                </button>
              </div>
            ))}
            {data.recent.length > 0 && (
              <>
                <h4>历史操作</h4>
                {data.recent.map((r) => (
                  <div key={r.id} className={css.row}>
                    <div>
                      {r.grant.name} · {kinds[r.kind]} · {statuses[r.status]}
                      <p className={styles.fieldHint}>
                        {date(r.updatedAt)} {r.groupId && ' · 频道 ' + r.groupId}{' '}
                        {r.resultId && ' · 记录 ' + r.resultId}
                      </p>
                    </div>
                  </div>
                ))}
              </>
            )}
          </>
        )}
      </div>
    </AdminSection>
  );
}
