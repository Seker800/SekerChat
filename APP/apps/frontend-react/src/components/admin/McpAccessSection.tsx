import { useEffect, useState } from 'react';
import { apiBaseUrl, fetchApi, parseResponse } from '../../lib/api-core';
import { AdminSection } from './AdminSection';
import styles from './AdminPage.module.css';
import css from './McpAccessSection.module.css';

const scopes: Record<string, string> = {
  allGroups: '读取有权查看的未加入频道',
  notes: '读写本人频道备注',
  files: '读取频道附件和产出内容',
  handoffs: '读取及新增网盘交接文档',
  message: '申请发送消息',
  state: '申请修改工作状态',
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
  pending: {
    id: string;
    grantId: string;
    kind: string;
    expiresAt: string;
    preview: {
      target: { name: string; server: string | null };
      input: {
        groupId: string;
        text?: string;
        replyToMessageId?: string;
        status?: string;
        reason?: string;
      };
      from?: string;
      archive?: boolean;
    };
  }[];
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
  function decide(id: string, approve: boolean) {
    void refresh(async () => {
      await api('/actions/' + id + (approve ? '/approve' : '/reject'), 'POST');
      setNotice(approve ? '操作已执行' : '已拒绝申请');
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
        {data?.pending.length ? (
          <div>
            <h4>待确认 · {data.pending.length}</h4>
            {data.pending.map(({ id, grantId, kind, expiresAt, preview: p }) => (
              <div key={id} className={css.row}>
                <div>
                  <strong>
                    {data.grants.find((g) => g.id === grantId)?.name} · {kinds[kind]} ·{' '}
                    {p.target.server} / {p.target.name}
                  </strong>
                  <p className={styles.fieldHint}>
                    频道 {p.input.groupId} · {date(expiresAt)} 前有效
                  </p>
                  {p.input.replyToMessageId && <p>回复消息 {p.input.replyToMessageId}</p>}
                  <div className={css.preview}>
                    {kind === 'message'
                      ? p.input.text
                      : `${p.from} → ${p.input.status}\n${p.input.reason || '未填写原因'}`}
                  </div>
                  {p.archive && <strong className={styles.errorText}>此操作将同时归档频道</strong>}
                  <div className={styles.buttonRow}>
                    <button
                      className={styles.button}
                      disabled={busy || Date.parse(expiresAt) <= Date.now()}
                      onClick={() => decide(id, true)}
                    >
                      {kind === 'message' ? '确认发送' : p.archive ? '确认修改并归档' : '确认修改'}
                    </button>
                    <button
                      className={styles.buttonSecondary}
                      disabled={busy}
                      onClick={() => decide(id, false)}
                    >
                      拒绝
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : null}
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
              备注和交接文档会直接保存。发送消息与修改状态需要你在本页刷新并逐条确认，申请 15
              分钟后过期。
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
                      setNotice('已撤销凭据及待确认申请');
                    })
                  }
                >
                  撤销
                </button>
              </div>
            ))}
            {data.recent.length > 0 && (
              <>
                <h4>最近操作</h4>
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
