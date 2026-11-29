import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Activity,
  Bot,
  Check,
  CheckCircle2,
  Cpu,
  Gauge,
  KeyRound,
  Layers,
  ListFilter,
  Loader2,
  Plus,
  Save,
  Server,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wand2,
  Wifi,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  Button,
  Card,
  Field,
  IconButton,
  Input,
  Modal,
  PageHeader,
  Pill,
  SectionHeader,
  Segmented,
  Select,
  Skeleton,
  SwitchRow,
  Textarea,
  Toggle,
  cx,
  useToast,
} from '../components/ui';

const TABS = [
  { id: 'general', label: '基础', icon: Gauge },
  { id: 'tmdb', label: 'TMDB', icon: Layers },
  { id: 'ai', label: 'AI 清洗', icon: Bot },
  { id: 'naming', label: '命名规则', icon: Wand2 },
  { id: 'filters', label: '过滤规则', icon: ListFilter },
  { id: 'notify', label: '通知', icon: Zap },
  { id: 'media', label: '媒体服务器', icon: Server },
  { id: 'network', label: '代理与安全', icon: ShieldCheck },
];

export default function Settings() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'general';
  const [settings, setSettings] = useState(null);
  const [presets, setPresets] = useState(null);
  const [preview, setPreview] = useState(null);
  const [saving, setSaving] = useState('');
  const toast = useToast();
  const previewTimer = useRef(null);

  const load = async () => {
    const [s, p] = await Promise.all([api.get('/api/settings'), api.get('/api/settings/presets')]);
    setSettings(s);
    setPresets(p);
  };

  useEffect(() => {
    load();
  }, []);

  const setField = (section, field, value) =>
    setSettings((prev) => ({ ...prev, [section]: { ...prev[section], [field]: value } }));

  const persist = async (section, patchOverride) => {
    setSaving(section);
    try {
      const r = await api.put('/api/settings', { [section]: patchOverride ?? settings[section] });
      setSettings(r.settings);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving('');
    }
  };

  // 命名预览
  useEffect(() => {
    if (!settings) return undefined;
    clearTimeout(previewTimer.current);
    previewTimer.current = setTimeout(() => {
      api
        .post('/api/settings/naming/preview', { naming: settings.naming })
        .then(setPreview)
        .catch(() => {});
    }, 350);
    return () => clearTimeout(previewTimer.current);
  }, [settings?.naming]);

  if (!settings || !presets) return <SettingsSkeleton />;

  return (
    <div className="animate-fade-up">
      <PageHeader title="设置" desc="所有改动即时生效，无需重启容器。" />

      <div className="grid gap-5 lg:grid-cols-[176px_1fr]">
        <nav className="no-scrollbar -mx-1 flex gap-1 overflow-x-auto px-1 lg:sticky lg:top-6 lg:mx-0 lg:h-fit lg:flex-col lg:px-0">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setParams({ tab: t.id })}
              className={cx(
                'flex shrink-0 items-center gap-2 rounded-[10px] px-3 py-2 text-[12.5px] font-medium transition-all duration-150',
                tab === t.id
                  ? 'bg-white text-ink-900 shadow-[0_1px_2px_rgba(16,17,20,.06),0_4px_14px_-8px_rgba(16,17,20,.25)]'
                  : 'text-ink-500 hover:bg-black/[0.04] hover:text-ink-800'
              )}
            >
              <t.icon size={14} className={tab === t.id ? 'text-[#0a84ff]' : 'text-ink-400'} />
              {t.label}
            </button>
          ))}
        </nav>

        <div className="min-w-0 space-y-4">
          {tab === 'general' ? (
            <GeneralTab settings={settings} setField={setField} persist={persist} saving={saving} />
          ) : null}
          {tab === 'tmdb' ? (
            <TmdbTab settings={settings} setField={setField} persist={persist} saving={saving} />
          ) : null}
          {tab === 'ai' ? (
            <AiTab settings={settings} setField={setField} persist={persist} saving={saving} presets={presets} />
          ) : null}
          {tab === 'naming' ? (
            <NamingTab
              settings={settings}
              setField={setField}
              persist={persist}
              saving={saving}
              presets={presets}
              preview={preview}
            />
          ) : null}
          {tab === 'filters' ? (
            <FiltersTab settings={settings} setField={setField} persist={persist} saving={saving} presets={presets} />
          ) : null}
          {tab === 'notify' ? (
            <NotifyTab settings={settings} setField={setField} persist={persist} saving={saving} presets={presets} />
          ) : null}
          {tab === 'media' ? (
            <MediaTab settings={settings} setField={setField} persist={persist} saving={saving} />
          ) : null}
          {tab === 'network' ? (
            <NetworkTab settings={settings} setField={setField} persist={persist} saving={saving} reload={load} />
          ) : null}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------ 基础 ------------------------------ */
function GeneralTab({ settings, setField, persist, saving }) {
  const g = settings.general;
  return (
    <>
      <Card className="p-4">
        <SectionHeader title="运行参数" desc="影响队列与监控的行为" />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="并发处理数" hint="同时刮削的任务数量，低配 NAS 建议 1-2">
            <Input
              type="number"
              min={1}
              max={8}
              value={g.concurrency}
              onChange={(e) => setField('general', 'concurrency', Number(e.target.value))}
              onBlur={() => persist('general')}
            />
          </Field>
          <Field label="定时补扫间隔（分钟）" hint="0 表示关闭。监控异常时的兜底扫描">
            <Input
              type="number"
              min={0}
              value={g.scanIntervalMin}
              onChange={(e) => setField('general', 'scanIntervalMin', Number(e.target.value))}
              onBlur={() => persist('general')}
            />
          </Field>
          <Field label="文件稳定等待（秒）" hint="文件大小连续无变化后才开始处理，避免半截文件">
            <Input
              type="number"
              min={3}
              value={g.settleSeconds}
              onChange={(e) => setField('general', 'settleSeconds', Number(e.target.value))}
              onBlur={() => persist('general')}
            />
          </Field>
          <Field label="日志保留（天）">
            <Input
              type="number"
              min={1}
              value={g.logRetentionDays}
              onChange={(e) => setField('general', 'logRetentionDays', Number(e.target.value))}
              onBlur={() => persist('general')}
            />
          </Field>
        </div>
        <div className="mt-2 divide-y divide-black/[0.05]">
          <SwitchRow
            title="启动时自动开始监控"
            desc="容器重启后自动挂载监控目录"
            checked={g.autoStartWatch !== false}
            onChange={(v) => {
              setField('general', 'autoStartWatch', v);
              setTimeout(() => persist('general', { ...g, autoStartWatch: v }), 0);
            }}
          />
        </div>
      </Card>
      <Card className="p-4">
        <SectionHeader title="工作流程" desc="从下载到入库的完整链路" />
        <div className="space-y-2.5">
          {[
            ['监控目录', 'chokidar 监听新文件，等待写入完成'],
            ['AI 初级清洗', '可选，把乱名整理成规范片名'],
            ['TMDB 匹配', '检索 + 置信度打分，低分转人工确认'],
            ['TMM 命名', '按模板生成目录与文件名'],
            ['转移 + 元数据', '移动/硬链接/复制，并写入 NFO 与图片'],
            ['通知', 'Bark / Telegram 等渠道推送结果'],
          ].map(([title, desc], i) => (
            <div key={title} className="flex items-start gap-2.5">
              <span className="mt-[1px] flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-black/[0.05] text-[10px] font-semibold text-ink-500">
                {i + 1}
              </span>
              <div>
                <span className="text-[12.5px] font-medium text-ink-800">{title}</span>
                <span className="ml-2 text-[11.5px] text-ink-400">{desc}</span>
              </div>
            </div>
          ))}
        </div>
      </Card>
      {saving === 'general' ? <SavedHint /> : null}
    </>
  );
}

/* ------------------------------ TMDB ------------------------------ */
function TmdbTab({ settings, setField, persist, saving }) {
  const t = settings.tmdb;
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState(null);

  const test = async () => {
    setTesting(true);
    try {
      await persist('tmdb');
      setResult(await api.post('/api/settings/test/tmdb'));
    } catch (err) {
      setResult({ ok: false, message: err.message });
    } finally {
      setTesting(false);
    }
  };

  return (
    <>
      <Card className="p-4">
        <SectionHeader
          title="TMDB 接入"
          desc="刮削数据来源，支持 v3 API Key 与 v4 Read Token"
          action={
            <Button variant="ghost" icon={Wifi} onClick={test} loading={testing}>
              测试连接
            </Button>
          }
        />
        <div className="space-y-3.5">
          <Field
            label="API Key / Read Access Token"
            hint="在 themoviedb.org → 设置 → API 中申请。以 eyJ 开头的 v4 Token 也可直接粘贴。"
          >
            <Input
              value={t.apiKey}
              onChange={(e) => setField('tmdb', 'apiKey', e.target.value)}
              onBlur={() => persist('tmdb')}
              placeholder="粘贴 API Key"
              type="password"
              className="font-mono text-[11.5px]"
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="首选语言">
              <Select
                value={t.language}
                onChange={(e) => {
                  setField('tmdb', 'language', e.target.value);
                  setTimeout(() => persist('tmdb', { ...t, language: e.target.value }), 0);
                }}
              >
                <option value="zh-CN">简体中文 (zh-CN)</option>
                <option value="zh-TW">繁体中文 (zh-TW)</option>
                <option value="en-US">English (en-US)</option>
                <option value="ja-JP">日本語 (ja-JP)</option>
              </Select>
            </Field>
            <Field label="兜底语言" hint="中文缺失时回退">
              <Select
                value={t.fallbackLanguage}
                onChange={(e) => {
                  setField('tmdb', 'fallbackLanguage', e.target.value);
                  setTimeout(() => persist('tmdb', { ...t, fallbackLanguage: e.target.value }), 0);
                }}
              >
                <option value="en-US">English (en-US)</option>
                <option value="zh-CN">简体中文</option>
                <option value="">不兜底</option>
              </Select>
            </Field>
          </div>
          <Field
            label={`匹配置信度阈值 · ${Math.round((t.minConfidence || 0) * 100)}%`}
            hint="低于阈值会转入「待确认」，可在任务页手动指定 TMDB 结果。建议 60%–70%"
          >
            <input
              type="range"
              min="30"
              max="95"
              step="1"
              value={Math.round((t.minConfidence || 0.62) * 100)}
              onChange={(e) => setField('tmdb', 'minConfidence', Number(e.target.value) / 100)}
              onMouseUp={() => persist('tmdb')}
              onTouchEnd={() => persist('tmdb')}
              className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-black/[0.09] accent-[#0a84ff]"
            />
          </Field>
          <details className="rounded-[11px] bg-black/[0.025] px-3 py-2">
            <summary className="cursor-pointer text-[12px] font-medium text-ink-500">高级：自定义 API 域名</summary>
            <div className="mt-3 space-y-3">
              <Field label="API Base URL" hint="自建反代时修改，默认 https://api.themoviedb.org/3">
                <Input
                  value={t.baseUrl}
                  onChange={(e) => setField('tmdb', 'baseUrl', e.target.value)}
                  onBlur={() => persist('tmdb')}
                  className="font-mono text-[11.5px]"
                />
              </Field>
              <Field label="图片 Base URL" hint="填到 /t/p 即可，尺寸由程序自动拼接；默认 https://image.tmdb.org/t/p">
                <Input
                  value={t.imageBase}
                  onChange={(e) => setField('tmdb', 'imageBase', e.target.value)}
                  onBlur={() => persist('tmdb')}
                  className="font-mono text-[11.5px]"
                />
              </Field>
            </div>
          </details>
        </div>
      </Card>

      {result ? (
        <Card className="p-4">
          <SectionHeader title="测试结果" />
          <div className="space-y-2">
            <ResultRow label="TMDB API" ok={result.ok} text={result.message} latency={result.latency} />
            {result.imageCdn ? (
              <ResultRow label="图片 CDN" ok={result.imageCdn.ok} text={result.imageCdn.message} latency={result.imageCdn.latency} />
            ) : null}
          </div>
          {!result.ok && result.status === 0 ? (
            <div className="mt-3 rounded-[10px] bg-[#fffaf2] px-3 py-2 text-[11.5px] leading-relaxed text-[#a45b00]">
              连接不上通常是网络问题：到「代理与安全」里配置 HTTP 代理，或检查 DNS。
            </div>
          ) : null}
        </Card>
      ) : null}
      {saving === 'tmdb' ? <SavedHint /> : null}
    </>
  );
}

/* ------------------------------ AI ------------------------------ */
function AiTab({ settings, setField, persist, saving, presets }) {
  const a = settings.ai;
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState(null);
  const [models, setModels] = useState([]);

  const test = async () => {
    setTesting(true);
    try {
      await persist('ai');
      const r = await api.post('/api/settings/test/ai');
      setResult(r);
      if (r.models?.length) setModels(r.models);
    } catch (err) {
      setResult({ ok: false, message: err.message });
    } finally {
      setTesting(false);
    }
  };

  return (
    <>
      <Card className="p-4">
        <SectionHeader
          title="AI 初级清洗"
          desc="可选。接入 llama.cpp / Ollama / LM Studio 等 OpenAI 兼容接口，把乱名整理成规范片名后再去 TMDB 检索。"
          action={
            <Button variant="ghost" icon={Wifi} onClick={test} loading={testing}>
              测试
            </Button>
          }
        />
        <div className="rounded-[11px] bg-[#f7fbff] px-3 py-2.5 text-[11.5px] leading-relaxed text-ink-500">
          未启用时完全跳过这一步，直接使用内置的本地文件名解析器。
          <span className="ml-1 text-ink-400">
            示例：<span className="mono">[Group] North.Harbor.S03E05.2160p.WEB-DL.DDP5.1.H.265-GRP.mkv</span> →
            <span className="mono"> North Harbor S03E05</span>
          </span>
        </div>
        <div className="mt-3 divide-y divide-black/[0.05]">
          <SwitchRow
            title="启用 AI 清洗"
            desc="每个任务会先调用一次模型（本地模型延迟通常 &lt; 2s）"
            checked={a.enabled}
            onChange={(v) => {
              setField('ai', 'enabled', v);
              setTimeout(() => persist('ai', { ...a, enabled: v }), 0);
            }}
          />
        </div>

        <div className={cx('mt-1 space-y-3.5 transition-opacity', !a.enabled && 'pointer-events-none opacity-45')}>
          <Field label="服务地址" hint="llama.cpp: http://192.168.1.10:8080/v1 ；Ollama: http://192.168.1.10:11434/v1">
            <Input
              value={a.baseUrl}
              onChange={(e) => setField('ai', 'baseUrl', e.target.value)}
              onBlur={() => persist('ai')}
              placeholder="http://127.0.0.1:8080/v1"
              className="font-mono text-[11.5px]"
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="模型名称" hint="llama.cpp 可随意填，Ollama 填 llama3.1 等">
              <div className="flex gap-2">
                <Input
                  value={a.model}
                  onChange={(e) => setField('ai', 'model', e.target.value)}
                  onBlur={() => persist('ai')}
                  placeholder="local-model"
                  className="font-mono text-[11.5px]"
                />
                <Select value={a.model} onChange={(e) => { setField('ai', 'model', e.target.value); setTimeout(() => persist('ai', { ...a, model: e.target.value }), 0); }} className="w-28 shrink-0">
                  <option value={a.model}>{a.model || '选择'}</option>
                  {models.filter((m) => m !== a.model).map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </Select>
              </div>
            </Field>
            <Field label="API Key" hint="本地服务通常留空">
              <Input
                value={a.apiKey}
                onChange={(e) => setField('ai', 'apiKey', e.target.value)}
                onBlur={() => persist('ai')}
                type="password"
                placeholder="可留空"
                className="font-mono text-[11.5px]"
              />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="超时（毫秒）">
              <Input
                type="number"
                value={a.timeoutMs}
                onChange={(e) => setField('ai', 'timeoutMs', Number(e.target.value))}
                onBlur={() => persist('ai')}
              />
            </Field>
            <Field label="温度">
              <Input
                type="number"
                step="0.1"
                min="0"
                max="1"
                value={a.temperature}
                onChange={(e) => setField('ai', 'temperature', Number(e.target.value))}
                onBlur={() => persist('ai')}
              />
            </Field>
            <Field label="最大输出 tokens">
              <Input
                type="number"
                value={a.maxTokens}
                onChange={(e) => setField('ai', 'maxTokens', Number(e.target.value))}
                onBlur={() => persist('ai')}
              />
            </Field>
          </div>
          <Field
            label="补充要求（可选）"
            hint="内置提示词已把输出格式固化（小模型靠示例才守规矩），这里只追加你的特殊要求；留空则完全使用内置提示词。"
          >
            <Textarea
              rows={4}
              value={a.prompt}
              onChange={(e) => setField('ai', 'prompt', e.target.value)}
              onBlur={() => persist('ai')}
              placeholder="例如：日文标题统一转罗马字；OVA 与剧场版按 movie 处理；发布组名不要作为标题。"
            />
          </Field>
          <details className="rounded-[10px] bg-black/[0.025] px-3 py-2">
            <summary className="cursor-pointer select-none text-[11.5px] font-medium text-ink-500">
              查看内置提示词（针对本地小模型优化）
            </summary>
            <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words mono text-[10.5px] leading-relaxed text-ink-400">
              {presets?.aiPrompt || ''}
            </pre>
          </details>
        </div>
      </Card>

      {result ? (
        <Card className="p-4">
          <SectionHeader title="测试结果" />
          <ResultRow label="模型服务" ok={result.ok} text={result.message} latency={result.latency} />
          {result.sample ? (
            <div className="mt-2 rounded-[9px] bg-black/[0.03] px-2.5 py-2 mono text-[10.5px] leading-relaxed text-ink-500">
              {result.sample}
            </div>
          ) : null}
        </Card>
      ) : null}
      {saving === 'ai' ? <SavedHint /> : null}
    </>
  );
}

/* ------------------------------ 命名 ------------------------------ */
function NamingTab({ settings, setField, persist, saving, presets, preview }) {
  const n = settings.naming;
  const fields = [
    ['movieFolder', '电影文件夹'],
    ['movieFile', '电影文件名'],
    ['tvFolder', '剧集文件夹'],
    ['seasonFolder', '季文件夹'],
    ['episodeFile', '剧集文件名'],
  ];

  return (
    <>
      <Card className="p-4">
        <SectionHeader title="命名模板" desc="默认使用 tinyMediaManager 标准，可切换预设或自定义 token" />
        <div className="mb-3 flex flex-wrap gap-1.5">
          {Object.entries(presets.naming).map(([key, p]) => (
            <button
              key={key}
              onClick={() => {
                const next = { ...n, preset: key, ...Object.fromEntries(Object.entries(p).filter(([k]) => k !== 'label')) };
                setSettingsNaming(setField, next);
                setTimeout(() => persist('naming', next), 0);
              }}
              className={cx(
                'rounded-[9px] border px-2.5 py-1.5 text-[11.5px] font-medium transition-all',
                n.preset === key
                  ? 'border-[#0a84ff]/40 bg-[#f7fbff] text-[#0a6bd6]'
                  : 'border-black/[0.06] bg-white text-ink-500 hover:border-black/[0.14]'
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="space-y-3">
          {fields.map(([key, label]) => (
            <Field key={key} label={label}>
              <Input
                value={n[key]}
                onChange={(e) => setField('naming', key, e.target.value)}
                onBlur={() => persist('naming')}
                className="font-mono text-[11.5px]"
              />
            </Field>
          ))}
        </div>
        <div className="mt-4">
          <div className="mb-1.5 text-[11px] font-medium text-ink-400">可用变量</div>
          <div className="flex flex-wrap gap-1">
            {presets.tokens.map(([token, desc]) => (
              <span
                key={token}
                title={desc}
                className="cursor-help rounded-[6px] bg-black/[0.05] px-1.5 py-0.5 mono text-[10.5px] text-ink-600"
              >
                {token}
              </span>
            ))}
          </div>
        </div>
      </Card>

      <Card className="p-4">
        <SectionHeader title="预览" desc="示例媒体生成的实际路径" />
        {preview ? (
          <div className="space-y-2">
            <PreviewRow label="电影" value={`/media/movies/${preview.movie}`} />
            <PreviewRow label="剧集" value={`/media/tv/${preview.tv}`} />
            <PreviewRow label="NFO" value={`${preview.nfo.movie} / ${preview.nfo.episode}`} muted />
          </div>
        ) : (
          <Skeleton className="h-16 w-full" />
        )}
      </Card>
      {saving === 'naming' ? <SavedHint /> : null}
    </>
  );
}

function setSettingsNaming(setField, next) {
  for (const [k, v] of Object.entries(next)) setField('naming', k, v);
}

function PreviewRow({ label, value, muted }) {
  return (
    <div className="flex items-start gap-3 rounded-[10px] bg-black/[0.025] px-3 py-2">
      <span className="mt-[1px] w-8 shrink-0 text-[10.5px] text-ink-400">{label}</span>
      <span className={cx('break-all mono text-[10.5px] leading-relaxed', muted ? 'text-ink-400' : 'text-ink-700')}>
        {value}
      </span>
    </div>
  );
}

/* ------------------------------ 过滤 ------------------------------ */
function FiltersTab({ settings, setField, persist, saving, presets }) {
  const f = settings.filters;
  const [input, setInput] = useState('');
  const [error, setError] = useState('');

  const add = () => {
    const v = input.trim();
    if (!v) return;
    try {
      new RegExp(v, 'i');
    } catch (err) {
      setError('正则有语法错误：' + err.message);
      return;
    }
    const next = [...(f.excludeRegex || []), v];
    setField('filters', 'excludeRegex', next);
    setInput('');
    setError('');
    setTimeout(() => persist('filters', { ...f, excludeRegex: next }), 0);
  };

  const remove = (idx) => {
    const next = f.excludeRegex.filter((_, i) => i !== idx);
    setField('filters', 'excludeRegex', next);
    setTimeout(() => persist('filters', { ...f, excludeRegex: next }), 0);
  };

  const addPreset = (patterns) => {
    const merged = [...new Set([...(f.excludeRegex || []), ...patterns])];
    setField('filters', 'excludeRegex', merged);
    setTimeout(() => persist('filters', { ...f, excludeRegex: merged }), 0);
  };

  return (
    <>
      <Card className="p-4">
        <SectionHeader title="基础过滤" desc="进入队列前的硬性条件" />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="最小文件大小（MB）" hint="过滤样本、预告片等小文件">
            <Input
              type="number"
              value={f.minSizeMB}
              onChange={(e) => setField('filters', 'minSizeMB', Number(e.target.value))}
              onBlur={() => persist('filters')}
            />
          </Field>
          <Field label="忽略的目录名" hint="逗号分隔，如 @eaDir, #recycle">
            <Input
              value={(f.ignorePaths || []).join(', ')}
              onChange={(e) => setField('filters', 'ignorePaths', e.target.value.split(',').map((s) => s.trim()).filter(Boolean))}
              onBlur={() => persist('filters')}
              className="font-mono text-[11.5px]"
            />
          </Field>
        </div>
        <div className="mt-1 divide-y divide-black/[0.05]">
          <SwitchRow
            title="启用过滤规则"
            desc="关闭后除了非视频文件，其他都会进队列"
            checked={f.enabled !== false}
            onChange={(v) => {
              setField('filters', 'enabled', v);
              setTimeout(() => persist('filters', { ...f, enabled: v }), 0);
            }}
          />
          <SwitchRow
            title="跳过样本与预告片"
            desc="文件名包含 sample / trailer / preview 时忽略"
            checked={f.skipSamples !== false}
            onChange={(v) => {
              setField('filters', 'skipSamples', v);
              setTimeout(() => persist('filters', { ...f, skipSamples: v }), 0);
            }}
          />
        </div>
      </Card>

      <Card className="p-4">
        <SectionHeader
          title="排除规则"
          desc="命中任意一条正则的文件不会进入刮削（用于排除特定版本）"
          action={
            <span className="mono text-[10.5px] text-ink-400">{(f.excludeRegex || []).length} 条</span>
          }
        />
        <div className="mb-3 space-y-1.5">
          {(f.excludeRegex || []).map((r, i) => (
            <div key={`${r}-${i}`} className="group flex items-center gap-2 rounded-[9px] bg-black/[0.03] px-2.5 py-1.5">
              <span className="shrink-0 mono text-[10px] text-ink-300">{String(i + 1).padStart(2, '0')}</span>
              <code className="min-w-0 flex-1 break-all mono text-[10.5px] text-ink-700">{r}</code>
              <IconButton icon={X} label="删除规则" onClick={() => remove(i)} className="opacity-0 group-hover:opacity-100" />
            </div>
          ))}
          {(f.excludeRegex || []).length === 0 ? (
            <div className="rounded-[9px] bg-black/[0.03] px-3 py-3 text-center text-[11.5px] text-ink-400">
              还没有排除规则
            </div>
          ) : null}
        </div>
        <div className="flex gap-2">
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && add()}
            placeholder="输入正则，例如 REMUX"
            className="font-mono text-[11.5px]"
          />
          <Button variant="ghost" icon={Plus} onClick={add}>
            添加
          </Button>
        </div>
        {error ? <p className="mt-1.5 text-[11px] text-[#d70015]">{error}</p> : null}

        <div className="mt-4">
          <div className="mb-1.5 text-[11px] font-medium text-ink-400">快速添加预设</div>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(presets.filterPresets).map(([label, patterns]) => (
              <button
                key={label}
                onClick={() => addPreset(patterns)}
                className="rounded-[8px] bg-black/[0.05] px-2 py-1 text-[11px] text-ink-600 transition-colors hover:bg-black/[0.09]"
              >
                + {label}
              </button>
            ))}
            <button
              onClick={() => addPreset(presets.defaultFilters)}
              className="rounded-[8px] bg-[#eaf3ff] px-2 py-1 text-[11px] text-[#0a6bd6] hover:bg-[#dceaff]"
            >
              恢复默认规则
            </button>
          </div>
        </div>
      </Card>
      {saving === 'filters' ? <SavedHint /> : null}
    </>
  );
}

/* ------------------------------ 通知 ------------------------------ */
function NotifyTab({ settings, setField, persist, saving, presets }) {
  const n = settings.notify;
  const [modal, setModal] = useState(false);
  const [testingId, setTestingId] = useState(null);
  const [results, setResults] = useState({});

  const channels = n.channels || [];
  const commit = (next, msg) => {
    const payload = { ...n, channels: next };
    setField('notify', 'channels', next);
    setTimeout(() => persist('notify', payload), 0);
  };

  const test = async (channel) => {
    setTestingId(channel.id);
    try {
      const r = await api.post('/api/settings/test/notify', { channel });
      setResults((prev) => ({ ...prev, [channel.id]: r }));
    } catch (err) {
      setResults((prev) => ({ ...prev, [channel.id]: { ok: false, message: err.message } }));
    } finally {
      setTestingId(null);
    }
  };

  return (
    <>
      <Card className="p-4">
        <SectionHeader
          title="通知渠道"
          desc="刮削完成或失败时推送"
          action={
            <Button variant="ghost" icon={Plus} onClick={() => setModal(true)}>
              添加渠道
            </Button>
          }
        />
        <div className="space-y-2">
          {channels.length === 0 ? (
            <div className="rounded-[12px] bg-black/[0.03] px-3 py-6 text-center text-[11.5px] text-ink-400">
              还没有通知渠道。推荐 Bark（iOS 免费且即时）。
            </div>
          ) : (
            channels.map((c) => {
              const meta = presets.channels.find((x) => x.type === c.type);
              const r = results[c.id];
              return (
                <div key={c.id} className="flex items-center gap-3 rounded-[12px] border border-black/[0.05] bg-white px-3 py-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-[9px] bg-black/[0.04] text-ink-500">
                    <Zap size={13} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] font-medium text-ink-800">{c.name || meta?.label || c.type}</div>
                    <div className="mono truncate text-[10.5px] text-ink-400">
                      {meta?.label || c.type}
                      {r ? ` · ${r.ok ? '推送成功' : r.message}` : ''}
                    </div>
                  </div>
                  <Toggle
                    checked={c.enabled !== false}
                    onChange={(v) =>
                      commit(
                        channels.map((x) => (x.id === c.id ? { ...x, enabled: v } : x)),
                        v ? '已启用' : '已停用'
                      )
                    }
                  />
                  <Button variant="quiet" loading={testingId === c.id} onClick={() => test(c)}>
                    测试
                  </Button>
                  <IconButton
                    icon={Trash2}
                    label="删除"
                    onClick={() => commit(channels.filter((x) => x.id !== c.id), '已删除渠道')}
                  />
                </div>
              );
            })
          )}
        </div>
      </Card>

      <Card className="p-4">
        <SectionHeader title="推送时机" />
        <div className="divide-y divide-black/[0.05]">
          <SwitchRow
            title="刮削完成"
            desc="包含片名、集数、输出路径"
            checked={n.on?.done !== false}
            onChange={(v) => {
              const next = { ...n, on: { ...n.on, done: v } };
              setField('notify', 'on', next.on);
              setTimeout(() => persist('notify', next), 0);
            }}
          />
          <SwitchRow
            title="刮削失败"
            desc="包含失败原因，便于排查"
            checked={n.on?.failed !== false}
            onChange={(v) => {
              const next = { ...n, on: { ...n.on, failed: v } };
              setField('notify', 'on', next.on);
              setTimeout(() => persist('notify', next), 0);
            }}
          />
          <SwitchRow
            title="文件被过滤跳过"
            desc="通常不需要，容易刷屏"
            checked={Boolean(n.on?.skipped)}
            onChange={(v) => {
              const next = { ...n, on: { ...n.on, skipped: v } };
              setField('notify', 'on', next.on);
              setTimeout(() => persist('notify', next), 0);
            }}
          />
        </div>
      </Card>

      <AddChannelModal
        open={modal}
        onClose={() => setModal(false)}
        presets={presets}
        onAdd={(channel) => {
          commit([...channels, channel], '渠道已添加');
          setModal(false);
        }}
      />
      {saving === 'notify' ? <SavedHint /> : null}
    </>
  );
}

function AddChannelModal({ open, onClose, presets, onAdd }) {
  const [type, setType] = useState('bark');
  const [name, setName] = useState('Bark');
  const [config, setConfig] = useState({});

  const meta = presets.channels.find((c) => c.type === type);

  useEffect(() => {
    if (open) {
      setType('bark');
      setName('Bark');
      setConfig({});
    }
  }, [open]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="添加通知渠道"
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            取消
          </Button>
          <Button
            variant="primary"
            onClick={() =>
              onAdd({
                id: Math.random().toString(36).slice(2, 10),
                type,
                name: name || meta?.label,
                enabled: true,
                config,
              })
            }
          >
            添加
          </Button>
        </>
      }
    >
      <div className="space-y-3.5 pb-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="类型">
            <Select
              value={type}
              onChange={(e) => {
                setType(e.target.value);
                const m = presets.channels.find((c) => c.type === e.target.value);
                setName(m?.label || e.target.value);
                setConfig({});
              }}
            >
              {presets.channels.map((c) => (
                <option key={c.type} value={c.type}>
                  {c.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="备注名称">
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
        </div>
        {meta?.fields?.map((f) => (
          <Field key={f.key} label={`${f.label}${f.required ? '' : '（可选）'}`}>
            <Input
              value={config[f.key] || ''}
              onChange={(e) => setConfig((prev) => ({ ...prev, [f.key]: e.target.value }))}
              placeholder={f.placeholder || ''}
              className="font-mono text-[11.5px]"
            />
          </Field>
        ))}
        {type === 'bark' ? (
          <div className="rounded-[10px] bg-black/[0.03] px-3 py-2 text-[11px] leading-relaxed text-ink-400">
            iOS 上安装 Bark App，首页复制形如 <span className="mono">https://api.day.app/xxxxxxxx</span> 的地址，
            把最后一段填入 Device Key 即可；自建服务器时同时填写「服务器」。
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

/* ------------------------------ 媒体服务器 ------------------------------ */
function MediaTab({ settings, setField, persist, saving }) {
  const m = settings.mediaServer;
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState(null);
  const [stats, setStats] = useState(null);

  useEffect(() => {
    api.get('/api/media/stats').then(setStats).catch(() => {});
  }, []);

  const test = async () => {
    setTesting(true);
    try {
      await persist('mediaServer');
      setResult(await api.post('/api/settings/test/media'));
      api.get('/api/media/stats').then(setStats).catch(() => {});
    } catch (err) {
      setResult({ ok: false, message: err.message });
    } finally {
      setTesting(false);
    }
  };

  return (
    <>
      <Card className="p-4">
        <SectionHeader
          title="Emby / Jellyfin"
          desc="读取影片数量、会话、播放记录用于概览展示"
          action={
            <Button variant="ghost" icon={Wifi} onClick={test} loading={testing}>
              测试连接
            </Button>
          }
        />
        <div className="divide-y divide-black/[0.05]">
          <SwitchRow
            title="启用"
            desc="关闭后概览页不显示媒体服务器数据"
            checked={m.enabled}
            onChange={(v) => {
              setField('mediaServer', 'enabled', v);
              setTimeout(() => persist('mediaServer', { ...m, enabled: v }), 0);
            }}
          />
        </div>
        <div className={cx('mt-1 space-y-3.5', !m.enabled && 'pointer-events-none opacity-45')}>
          <div className="grid gap-3 sm:grid-cols-[140px_1fr]">
            <Field label="类型">
              <Select
                value={m.type}
                onChange={(e) => {
                  setField('mediaServer', 'type', e.target.value);
                  setTimeout(() => persist('mediaServer', { ...m, type: e.target.value }), 0);
                }}
              >
                <option value="jellyfin">Jellyfin</option>
                <option value="emby">Emby</option>
              </Select>
            </Field>
            <Field label="服务器地址" hint="例如 http://192.168.1.5:8096（不要带结尾斜杠）">
              <Input
                value={m.url}
                onChange={(e) => setField('mediaServer', 'url', e.target.value)}
                onBlur={() => persist('mediaServer')}
                placeholder="http://192.168.1.5:8096"
                className="font-mono text-[11.5px]"
              />
            </Field>
          </div>
          <Field label="API Key" hint="媒体服务器 → 控制台 → API 密钥 中创建">
            <Input
              value={m.apiKey}
              onChange={(e) => setField('mediaServer', 'apiKey', e.target.value)}
              onBlur={() => persist('mediaServer')}
              type="password"
              className="font-mono text-[11.5px]"
            />
          </Field>
        </div>
      </Card>

      {result ? (
        <Card className="p-4">
          <ResultRow label="连接" ok={result.ok} text={result.message} latency={result.latency} />
        </Card>
      ) : null}

      {stats?.counts ? (
        <Card className="p-4">
          <SectionHeader title="当前媒体库" desc={stats.server?.name} />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['电影', stats.counts.movies],
              ['剧集', stats.counts.series],
              ['单集', stats.counts.episodes],
              ['用户', stats.users?.length || 0],
            ].map(([label, value]) => (
              <div key={label} className="rounded-[11px] bg-black/[0.025] px-3 py-2.5">
                <div className="text-[10.5px] text-ink-400">{label}</div>
                <div className="text-[18px] font-semibold tabular-nums">{value}</div>
              </div>
            ))}
          </div>
        </Card>
      ) : null}
      {saving === 'mediaServer' ? <SavedHint /> : null}
    </>
  );
}

/* ------------------------------ 网络 ------------------------------ */
function NetworkTab({ settings, setField, persist, saving, reload }) {
  const p = settings.proxy;
  const [testing, setTesting] = useState(false);
  const [results, setResults] = useState(null);
  const [sec, setSec] = useState({
    username: settings.security?.username || 'admin',
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
    authEnabled: Boolean(settings.security?.authEnabled),
  });
  const toast = useToast();

  const runTest = async () => {
    setTesting(true);
    try {
      await persist('proxy');
      const r = await api.post('/api/settings/nettest');
      setResults(r.results || []);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setTesting(false);
    }
  };

  const saveSecurity = async () => {
    if (sec.newPassword && sec.newPassword !== sec.confirmPassword) {
      toast.error('两次输入的新密码不一致');
      return;
    }
    if (!sec.currentPassword) {
      toast.error('请输入当前密码');
      return;
    }
    try {
      const r = await api.post('/api/settings/security', {
        username: sec.username,
        authEnabled: sec.authEnabled,
        currentPassword: sec.currentPassword,
        newPassword: sec.newPassword || undefined,
      });
      toast.success(r.passwordChanged ? '密码已更新，其他设备需重新登录' : '安全设置已更新');
      setSec((s) => ({ ...s, currentPassword: '', newPassword: '', confirmPassword: '' }));
      reload();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const scopes = [
    ['tmdb', 'TMDB / 图片 CDN'],
    ['ai', 'AI 模型服务'],
    ['notify', '通知推送'],
    ['mediaServer', '媒体服务器'],
  ];

  return (
    <>
      <Card className="p-4">
        <SectionHeader title="HTTP 代理" desc="TMDB 在部分网络环境需要代理才能访问" />
        <div className="divide-y divide-black/[0.05]">
          <SwitchRow
            title="启用代理"
            desc="仅影响本应用发起的请求，不影响容器其它流量"
            checked={p.enabled}
            onChange={(v) => {
              setField('proxy', 'enabled', v);
              setTimeout(() => persist('proxy', { ...p, enabled: v }), 0);
            }}
          />
        </div>
        <div className={cx('mt-1 space-y-3.5', !p.enabled && 'pointer-events-none opacity-45')}>
          <Field label="代理地址" hint="支持 http:// 与 socks5://，例如 http://192.168.1.2:7890">
            <Input
              value={p.url}
              onChange={(e) => setField('proxy', 'url', e.target.value)}
              onBlur={() => persist('proxy')}
              placeholder="http://127.0.0.1:7890"
              className="font-mono text-[11.5px]"
            />
          </Field>
          <Field label="不走代理的地址" hint="逗号分隔，内网地址建议加入">
            <Input
              value={p.noProxy}
              onChange={(e) => setField('proxy', 'noProxy', e.target.value)}
              onBlur={() => persist('proxy')}
              className="font-mono text-[11.5px]"
            />
          </Field>
          <div>
            <div className="mb-2 text-[12px] font-medium text-ink-500">代理适用范围</div>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {scopes.map(([key, label]) => (
                <label
                  key={key}
                  className="flex cursor-pointer items-center justify-between rounded-[10px] bg-black/[0.025] px-3 py-2"
                >
                  <span className="text-[12px] text-ink-700">{label}</span>
                  <Toggle
                    checked={Boolean(p.scope?.[key])}
                    onChange={(v) => {
                      const next = { ...p, scope: { ...p.scope, [key]: v } };
                      setField('proxy', 'scope', next.scope);
                      setTimeout(() => persist('proxy', next), 0);
                    }}
                  />
                </label>
              ))}
            </div>
          </div>
        </div>
      </Card>

      <Card className="p-4">
        <SectionHeader
          title="连通性测试"
          desc="逐项检查外网依赖"
          action={
            <Button variant="ghost" icon={Activity} onClick={runTest} loading={testing}>
              开始测试
            </Button>
          }
        />
        {results ? (
          <div className="space-y-1.5">
            {results.map((r) => (
              <div key={r.id} className="flex items-center gap-2.5 rounded-[10px] bg-black/[0.025] px-3 py-2">
                {r.ok ? (
                  <CheckCircle2 size={13} className="shrink-0 text-[#34c759]" />
                ) : (
                  <XCircle size={13} className="shrink-0 text-[#ff453a]" />
                )}
                <span className="min-w-0 flex-1 truncate text-[12px] text-ink-700">{r.label}</span>
                {r.proxied ? <Pill color="#5e5ce6" bg="rgba(94,92,230,.1)">代理</Pill> : null}
                <span className="shrink-0 mono text-[10.5px] text-ink-400">{r.latency}ms</span>
                <span className={cx('w-40 shrink-0 truncate text-right text-[10.5px]', r.ok ? 'text-ink-400' : 'text-[#d70015]')}>
                  {r.message}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-[11px] bg-black/[0.025] px-3 py-6 text-center text-[11.5px] text-ink-400">
            点击「开始测试」检查 TMDB、图片 CDN、AI 服务与媒体服务器的连通性。
          </div>
        )}
      </Card>

      <Card className="p-4">
        <SectionHeader title="访问保护" desc="登录后才能访问任何接口，避免局域网内被随意操作" />
        <div className="divide-y divide-black/[0.05]">
          <SwitchRow
            title="启用登录"
            desc="关闭后无需账号即可访问（不推荐，仍会校验当前密码）"
            checked={sec.authEnabled}
            onChange={(v) => setSec((s) => ({ ...s, authEnabled: v }))}
          />
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="用户名">
            <Input
              value={sec.username}
              onChange={(e) => setSec((s) => ({ ...s, username: e.target.value }))}
              autoComplete="username"
            />
          </Field>
          <Field label="当前密码" hint="修改用户名 / 密码或关闭登录时必填">
            <Input
              type="password"
              value={sec.currentPassword}
              onChange={(e) => setSec((s) => ({ ...s, currentPassword: e.target.value }))}
              placeholder="••••••••"
              autoComplete="current-password"
            />
          </Field>
          <Field label="新密码" hint="留空表示不修改，至少 8 位">
            <Input
              type="password"
              value={sec.newPassword}
              onChange={(e) => setSec((s) => ({ ...s, newPassword: e.target.value }))}
              placeholder="••••••••"
              autoComplete="new-password"
            />
          </Field>
          <Field label="确认新密码">
            <Input
              type="password"
              value={sec.confirmPassword}
              onChange={(e) => setSec((s) => ({ ...s, confirmPassword: e.target.value }))}
              placeholder="••••••••"
              autoComplete="new-password"
            />
          </Field>
        </div>
        <div className="mt-3 flex items-center justify-between gap-3">
          <p className="text-[10.5px] leading-relaxed text-ink-300">
            会话有效期 {settings.security?.sessionDays || 7} 天，改密后其他设备自动退出。
            忘记密码时用 <span className="mono">RESET_AUTH=1</span> 重启容器重新初始化。
          </p>
          <Button variant="primary" icon={ShieldCheck} onClick={saveSecurity}>
            保存安全设置
          </Button>
        </div>
      </Card>
      {saving === 'proxy' ? <SavedHint /> : null}
    </>
  );
}

/* ------------------------------ 小部件 ------------------------------ */
function ResultRow({ label, ok, text, latency }) {
  return (
    <div className="flex items-center gap-2.5 rounded-[10px] bg-black/[0.025] px-3 py-2">
      {ok ? <CheckCircle2 size={13} className="text-[#34c759]" /> : <XCircle size={13} className="text-[#ff453a]" />}
      <span className="text-[12px] text-ink-700">{label}</span>
      <span className="min-w-0 flex-1 truncate text-right text-[11px] text-ink-400">{text}</span>
      {latency ? <span className="mono shrink-0 text-[10.5px] text-ink-300">{latency}ms</span> : null}
    </div>
  );
}

function SavedHint() {
  return (
    <div className="flex items-center gap-1.5 px-1 text-[11px] text-ink-400">
      <Loader2 size={11} className="animate-spin" /> 正在保存…
    </div>
  );
}

function SettingsSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-9 w-32" />
      <div className="grid gap-5 lg:grid-cols-[176px_1fr]">
        <div className="space-y-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-8 w-full" />
          ))}
        </div>
        <Skeleton className="h-72 w-full" />
      </div>
    </div>
  );
}
