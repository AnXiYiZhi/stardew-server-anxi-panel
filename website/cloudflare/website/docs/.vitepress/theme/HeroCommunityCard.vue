<script setup lang="ts">
import { withBase } from 'vitepress'
declare const __PUBLIC_COMMUNITY__: { number: string, link: string }
const { number: QQ_GROUP_NUMBER, link: QQ_GROUP_JOIN_URL } = __PUBLIC_COMMUNITY__
</script>

<template>
  <div class="hero-community-card" role="group" aria-label="交流与反馈">
    <span class="hero-community-card__icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" role="presentation">
        <path d="M7 18.5 3.5 21v-4.8A8.1 8.1 0 0 1 2 11.5C2 6.8 6.5 3 12 3s10 3.8 10 8.5S17.5 20 12 20a11.6 11.6 0 0 1-5-.9" />
        <path d="M7.7 11.7h.01M12 11.7h.01M16.3 11.7h.01" />
      </svg>
    </span>

    <span class="hero-community-card__copy">
      <strong>有问题或建议？</strong>
      <small v-if="QQ_GROUP_NUMBER">群号 <b>{{ QQ_GROUP_NUMBER }}</b></small>
    </span>

    <div class="hero-community-card__links">
      <a v-if="QQ_GROUP_JOIN_URL" class="hero-community-card__action" :href="QQ_GROUP_JOIN_URL" target="_blank" rel="noopener noreferrer"
        :aria-label="'加入 QQ 群 ' + QQ_GROUP_NUMBER + '（新窗口打开）'">
        加入 QQ 群
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="M5 15 15 5M5 5h10v10" />
        </svg>
      </a>
      <a class="hero-community-card__action" :href="withBase('/feedback/')">
        反馈中心
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="m7 4 6 6-6 6" />
        </svg>
      </a>
    </div>
  </div>
</template>

<style scoped>
.hero-community-card {
  --community-accent: #16745d;
  --community-ink: #18362d;
  --community-muted: #64766f;
  container: community / inline-size;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 13px;
  width: min(100%, 456px);
  min-height: 72px;
  margin-top: 20px;
  padding: 12px 15px;
  border: 1px solid color-mix(in srgb, var(--community-accent) 22%, transparent);
  border-radius: 16px;
  background:
    radial-gradient(circle at 9% 15%, rgb(255 255 255 / 88%), transparent 34%),
    linear-gradient(118deg, #f4fbf8 0%, #f0f7f5 58%, #edf6f8 100%);
  box-shadow: 0 10px 26px rgb(31 74 61 / 8%);
  color: var(--community-ink);
}

.hero-community-card__icon {
  display: grid;
  width: 44px;
  height: 44px;
  place-items: center;
  border: 1px solid color-mix(in srgb, var(--community-accent) 20%, transparent);
  border-radius: 13px;
  background: color-mix(in srgb, var(--community-accent) 10%, white);
  color: var(--community-accent);
}

.hero-community-card__icon svg {
  width: 23px;
  height: 23px;
  fill: none;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 1.65;
}

.hero-community-card__copy {
  display: flex;
  align-items: flex-start;
  flex-direction: column;
  min-width: 0;
  text-align: left;
}

.hero-community-card__copy strong,
.hero-community-card__copy small {
  display: block;
  width: 100%;
  text-align: left;
}

.hero-community-card__copy strong {
  font-size: 14px;
  font-weight: 760;
  line-height: 1.35;
  letter-spacing: -0.015em;
}

.hero-community-card__copy small {
  margin-top: 4px;
  color: var(--community-muted);
  font-size: 12px;
  font-weight: 560;
  line-height: 1.35;
  white-space: nowrap;
}

.hero-community-card__copy b {
  user-select: all;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}

.hero-community-card__links {
  display: flex;
  align-items: center;
  gap: 8px;
}

.hero-community-card__links::before {
  content: "";
  order: 1;
  width: 1px;
  height: 18px;
  background: color-mix(in srgb, var(--community-accent) 24%, transparent);
}

.hero-community-card__action:last-child { order: 2; }

.hero-community-card__action {
  display: inline-flex;
  justify-content: center;
  padding: 0 6px;
  border-radius: 9px;
  touch-action: manipulation;
  text-decoration: none;
  transition: background-color 160ms ease;
  min-height: 44px;
  align-items: center;
  gap: 5px;
  color: var(--community-accent);
  font-size: 13px;
  font-weight: 700;
  white-space: nowrap;
}

.hero-community-card__action svg {
  width: 17px;
  height: 17px;
  fill: none;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 1.8;
  transition: transform 180ms ease;
}

.hero-community-card__action:focus-visible {
  outline: 3px solid color-mix(in srgb, var(--community-accent) 34%, transparent);
  outline-offset: 3px;
}

:global(html.dark .hero-community-card) {
  --community-accent: #7ec8b0;
  --community-ink: #e7f1ed;
  --community-muted: #9eaea8;
  border-color: rgb(126 200 176 / 22%);
  background:
    radial-gradient(circle at 9% 15%, rgb(255 255 255 / 4%), transparent 35%),
    linear-gradient(118deg, #14241f 0%, #13211d 58%, #142126 100%);
  box-shadow: 0 12px 28px rgb(0 0 0 / 18%);
}

:global(html.dark .hero-community-card .hero-community-card__icon) {
  background: rgb(126 200 176 / 10%);
}

@media (hover: hover) and (pointer: fine) {
  .hero-community-card__action:hover {
    background: color-mix(in srgb, var(--community-accent) 9%, transparent);
  }

  .hero-community-card__action:first-child:hover svg {
    transform: translate(1px, -1px);
  }

  .hero-community-card__action:last-child:hover svg {
    transform: translateX(2px);
  }
}

@media (max-width: 639px) {
  .hero-community-card {
    width: 100%;
    min-height: 68px;
    margin-top: 18px;
    padding: 11px 13px;
    border-radius: 14px;
  }

  .hero-community-card__icon {
    width: 42px;
    height: 42px;
    border-radius: 12px;
  }
}

@container community (max-width: 390px) {
  .hero-community-card__copy { grid-column: 2 / -1; }
  .hero-community-card__links {
    grid-column: 1 / -1;
    border-top: 1px solid color-mix(in srgb, var(--community-accent) 16%, transparent);
    margin: -3px 0 -7px;
    gap: 4px;
  }
  .hero-community-card__action { flex: 1; padding-inline: 0; }
}

@media (prefers-reduced-motion: reduce) {
  .hero-community-card__action,
  .hero-community-card__action svg {
    transition: none;
  }
}
</style>
