<script setup lang="ts">
import { ref, onMounted } from 'vue';
import type { components } from '@sekerchat/contracts/openapi';

type Group = components['schemas']['GroupResponseDto'];
const variants = [
  { id: 'caption', title: '独立图注', reference: 'Music' },
  { id: 'overlay', title: '图内渐变', reference: 'TV' },
  { id: 'tint', title: '色彩延伸', reference: 'Photos' },
];
const light = ref(false);
const selected = ref('');
const groups = ref<Group[]>([]);
const error = ref('');
const loading = ref(true);
const zoom = ref('');
const broken = ref(new Set<string>());

function imageUrl(group: Group) {
  const cover = group.coverImage!;
  return `/api/groups/${encodeURIComponent(group.id)}/files/${encodeURIComponent(cover.fileId)}/${cover.hasThumbnail ? 'thumbnail' : 'content'}`;
}

async function load() {
  loading.value = true;
  error.value = '';
  try {
    const response = await fetch('/api/groups?view=summary');
    if (!response.ok) throw new Error(response.status === 401
      ? '请先在本地工作区登录，再重新加载。'
      : `无法读取本地频道（${response.status}）`);
    const rows: Group[] = await response.json();
    groups.value = rows.filter(row => row.coverImage && !row.isDM && !row.archivedAt);
    broken.value.clear();
  } catch (e) {
    error.value = e instanceof Error ? e.message : '读取失败';
  } finally {
    loading.value = false;
  }
}
onMounted(load);
</script>

<template>
  <main :class="{ light }">
    <div class="wrap">
      <header>
        <div>
          <small>SekerChat / UI LAB</small>
          <h1>频道头图 <span>3:1</span></h1>
        </div>
        <button class="theme" @click="light = !light">{{ light ? '切换深色' : '切换浅色' }}</button>
      </header>
      <nav aria-label="预览方式">
        <button :aria-pressed="!zoom" @click="zoom = ''">并排对比</button>
        <button
v-for="v in variants" :key="v.id" :aria-pressed="zoom === v.id"
          @click="zoom = v.id"
>
{{ v.title }}
</button>
      </nav>
      <p>点击频道可同步选中，再点取消。仅预览，不修改频道。</p>
      <p v-if="loading">正在加载频道…</p>
      <p v-else-if="error || !groups.length" role="alert">
        {{ error || '当前账号还没有设置头图的频道。' }}
        <button @click="load">重新加载</button>
      </p>
      <div v-else class="columns" :class="{ single: zoom }">
        <section v-for="(v, i) in variants" v-show="!zoom || zoom === v.id" :key="v.id" :class="v.id">
          <h2><span>0{{ i + 1 }}</span>{{ v.title }}<small>{{ v.reference }}</small></h2>
          <button
v-for="g in groups" :key="g.id" class="channel" :aria-pressed="selected === g.id"
            @click="selected = selected === g.id ? '' : g.id"
>
            <div class="picture">
              <span v-if="broken.has(g.id)">图片加载失败</span>
              <img v-else :src="imageUrl(g)" alt="" @error="broken.add(g.id)" />
            </div>
            <div class="label">
              <img v-if="v.id === 'tint' && !broken.has(g.id)" class="bleed" :src="imageUrl(g)" alt="" />
              <span class="status" aria-hidden="true">{{ selected === g.id ? '✓' : '○' }}</span>
              <strong :title="g.name">{{ g.name }}</strong>
              <time :datetime="g.updatedAt">{{ new Date(g.updatedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) }}</time>
            </div>
          </button>
        </section>
      </div>
    </div>
  </main>
</template>

<style scoped>
:global(body) { margin: 0; font: 14px -apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif; }
* { box-sizing: border-box; }
main {
  --bg: #171719; --panel: #262628; --ink: #f5f5f7; --dim: #b0b0ba; --line: #ffffff1c;
  --accent: #62adff; --veil: #111117ad;
  min-height: 100vh; background: var(--bg); color: var(--ink); padding: 36px clamp(14px, 3vw, 44px);
}
.light { --bg: #fff; --panel: #f1f2f5; --ink: #202126; --dim: #60616a; --line: #14151a22; --accent: #0067cc; --veil: #ffffffad; }
.wrap { max-width: 1110px; margin: auto; }
header, h2, nav, .label { display: flex; align-items: center; gap: 8px; }
header { justify-content: space-between; }
small, p, h1 span, h2 span, time { color: var(--dim); }
small { font-size: 12px; font-weight: 500; letter-spacing: .04em; }
h1 { font-size: 28px; margin: 6px 0 0; }
h1 span { font-size: 16px; font-weight: 500; margin-left: 5px; }
button { cursor: pointer; font: inherit; color: inherit; background: none; border: none; padding: 0; }
button:focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; }
nav, .theme { border-radius: 12px; padding: 4px; background: var(--panel); }
nav { margin-top: 24px; width: fit-content; gap: 1px; }
nav button, .theme { padding: 7px clamp(6px, 1.4vw, 16px); font-size: 13px; border-radius: 9px; }
nav button[aria-pressed=true], .theme:hover { background: var(--ink); color: var(--bg); }
p { font-size: 13px; margin: 14px 0 22px; }
p button { color: var(--accent); margin-left: 8px; }
.columns { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: clamp(10px, 1.6vw, 22px); }
.columns.single { grid-template-columns: minmax(0,348px); justify-content: center; }
section { min-width: 0; border-radius: 20px; background: var(--panel); padding: 0 12px 16px; align-self: start; }
h2 { font-size: 16px; margin: 18px 4px; }
h2 span { font-size: 12px; font-variant-numeric: tabular-nums; }
h2 small { margin-left: auto; }
.channel { display: block; width: 100%; border-radius: 12px; position: relative; text-align: left; }
.channel + .channel { margin-top: 14px; }
.picture { aspect-ratio: 3 / 1; border-radius: inherit; overflow: hidden; background: var(--line); display: grid; place-items: center; grid-template: minmax(0,1fr) / minmax(0,1fr); }
img { display: block; width: 100%; height: 100%; object-fit: cover; min-height: 0; }
.label { height: 42px; padding: 0 10px; position: relative; isolation: isolate; }
.status { flex: none; display: grid; place-items: center; width: 23px; height: 23px; border-radius: 50%; background: color-mix(in srgb,currentColor 13%,transparent); }
strong { font-size: 14px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
time { margin-left: auto; font-size: 12px; font-variant-numeric: tabular-nums; }
.caption .label { padding-inline: 4px; height: 35px; }
.caption .channel[aria-pressed=true] { color: var(--accent); }
.overlay .label { position: absolute; inset: auto 0 0; color: white; border-radius: 0 0 12px 12px; }
.overlay .label::before { content: ''; position: absolute; inset: -24px 0 0; z-index: -1; background: linear-gradient(transparent,#0009 48%,#000d); border-radius: inherit; }
.overlay time, .tint time { color: inherit; }
.tint .channel { overflow: hidden; }
.tint .picture { border-radius: 0; }

.bleed { position: absolute; bottom: -10px; left: -8%; width: 116%; height: 100px; object-position: bottom; filter: blur(10px) saturate(165%); mask-image: linear-gradient(transparent 24%, black 54%); z-index: -2; }
.tint .label::before { content: ''; position: absolute; inset: -22px 0 0; background: linear-gradient(transparent, var(--veil) 48%); z-index: -1; }
.channel:hover { box-shadow: 0 0 0 2px var(--line); }
.channel[aria-pressed=true] { box-shadow: 0 0 0 2px var(--accent); }
.channel[aria-pressed=true] .status { background: #076bd5; color: white; }
@media(max-width: 760px) {
  .columns { grid-template-columns: minmax(0,348px); justify-content: center; }
  main { padding-top: 20px; }
  nav { width: 100%; }
  nav button { flex: 1; white-space: nowrap; padding-inline: 1px; font-size: 12px; }
}
</style>
