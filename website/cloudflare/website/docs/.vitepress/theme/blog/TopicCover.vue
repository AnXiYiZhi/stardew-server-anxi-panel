<script setup lang="ts">
import { useId } from 'vue'
import AccessCovers from './AccessCovers.vue'
import PlayCovers from './PlayCovers.vue'
import KnownCovers from './KnownCovers.vue'

defineProps<{ cover: number }>()

// Distinct paint IDs keep gradients attached to their own card after filtering.
const prefix = useId()
const id = (name: string) => prefix + '-' + name
const paint = (name: string) => 'url(#' + id(name) + ')'
const clay = {
  blue: ['#789dff', '#2b58ea', '#142d9f'],
  navy: ['#6574a0', '#303967', '#151633'],
  cream: ['#fffefa', '#fff3db', '#c6987a'],
  sky: ['#ccf9ff', '#60d3ff', '#226aca'],
  orange: ['#ffba57', '#ff8026', '#bd3a08'],
  gold: ['#fff080', '#ffc11c', '#dd7907'],
  red: ['#ff908a', '#fa4844', '#b82324'],
  lilac: ['#d291ff', '#9546eb', '#5420a7'],
  green: ['#c8ff65', '#82d622', '#298724'],
  teal: ['#68f2db', '#0ab9a8', '#087078'],
  wood: ['#fdb579', '#bd6239', '#76341b']
}
</script>

<template>
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 200" aria-hidden="true" focusable="false">
    <defs>
      <radialGradient v-for="(stops, key) in clay" :id="id(key)" :key="key" cx=".37" cy=".15" r=".91">
        <stop :stop-color="stops[0]" />
        <stop offset=".67" :stop-color="stops[1]" />
        <stop offset="1" :stop-color="stops[2]" />
      </radialGradient>
      <radialGradient :id="id('shade')">
        <stop stop-color="#382043" stop-opacity=".42" />
        <stop offset=".65" stop-color="#492351" stop-opacity=".18" />
        <stop offset="1" stop-color="#492351" stop-opacity="0" />
      </radialGradient>
      <!-- Narrow raised rims and lower contact shadows give each piece a rounded edge. -->
      <filter :id="id('rim')" x="-25%" y="-25%" width="150%" height="160%" color-interpolation-filters="sRGB">
        <feGaussianBlur in="SourceAlpha" stdDeviation="2.1" result="blur" />
        <feOffset in="blur" dy="-2.8" result="up" />
        <feComposite in="SourceAlpha" in2="up" operator="out" result="bottom" />
        <feFlood flood-color="#420f26" flood-opacity=".32" />
        <feComposite in2="bottom" operator="in" />
        <feComposite in2="SourceGraphic" operator="over" result="body" />
        <feOffset in="blur" dx="1" dy="2" result="down" />
        <feComposite in="SourceAlpha" in2="down" operator="out" result="top" />
        <feFlood flood-color="white" flood-opacity=".7" />
        <feComposite in2="top" operator="in" />
        <feComposite in2="body" operator="over" />
      </filter>
      <filter :id="id('lift')" x="-40%" y="-40%" width="180%" height="190%">
        <feDropShadow dx="0" dy="4" stdDeviation="3" flood-color="#3e1333" flood-opacity=".35" />
      </filter>
    </defs>

    <!-- A tablet and a phone showing the same rolling hills. -->
    <g v-if="cover === 10">
      <path fill="#9fe8d7" d="M0 0H360V200H0Z" />
      <ellipse cx="179" cy="179" rx="158" ry="18" :fill="paint('shade')" />
      <g transform="rotate(-6 146 102)">
        <rect x="42" y="34" width="210" height="141" rx="23" fill="#132893" />
        <rect x="47" y="28" width="207" height="141" rx="22" :fill="paint('blue')" :filter="paint('rim')" />
        <rect x="60" y="40" width="181" height="117" rx="13" fill="#1d2769" />
        <rect x="63" y="43" width="175" height="111" rx="11" :fill="paint('sky')" />
        <circle cx="105" cy="82" r="20" :fill="paint('gold')" :filter="paint('rim')" />
        <path d="M63 121Q103 76 162 125L232 94V149H63Z" :fill="paint('teal')" />
        <path d="M63 138Q92 142 139 111T238 100V145Q238 154 226 154H74Q63 154 63 143Z" :fill="paint('green')" />
        <path fill="#fff" opacity=".85" d="M135 77a7 7 0 0 1 7-8 12 12 0 0 1 23-1 8 8 0 0 1 6 15h-30q-6 0-6-6Z" />
      </g>
      <g transform="rotate(8 259 114)" :filter="paint('lift')">
        <rect x="213" y="48" width="86" height="139" rx="19" fill="#8d3117" />
        <rect x="217" y="44" width="86" height="139" rx="19" :fill="paint('orange')" :filter="paint('rim')" />
        <rect x="225" y="53" width="70" height="118" rx="11" fill="#44233b" />
        <rect x="228" y="56" width="64" height="112" rx="9" :fill="paint('sky')" />
        <path d="M246 56h28q0 7-7 7h-14q-7 0-7-7Z" fill="#44233b" />
        <circle cx="251" cy="106" r="13" :fill="paint('gold')" />
        <path d="M228 133Q247 108 292 144V162H228Z" :fill="paint('teal')" />
        <path d="M228 151Q245 151 261 134T292 125V158Q292 168 282 168H238Q228 168 228 158Z" :fill="paint('green')" />
      </g>
      <g :filter="paint('lift')">
        <circle cx="219" cy="47" r="38" :fill="paint('lilac')" :filter="paint('rim')" />
        <path d="M196 40Q219 19 242 40M205 51Q219 38 233 51" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" />
        <circle cx="219" cy="62" r="5" fill="white" />
      </g>
    </g>

    <!-- Two puzzle pieces with matching sync arrows. -->
    <g v-else-if="cover === 11">
      <path fill="#ffc3a6" d="M0 0H360V200H0Z" />
      <ellipse cx="180" cy="181" rx="158" ry="16" :fill="paint('shade')" />
      <g transform="rotate(-9 103 108)">
        <path d="M43 159V77Q43 63 57 63H85C72 29 130 29 117 63H146Q160 63 160 77V98C124 85 124 145 160 132V159Q160 173 146 173H57Q43 173 43 159Z" fill="#23348d" />
        <path d="M49 153V71Q49 57 63 57H91C78 23 136 23 123 57H152Q166 57 166 71V92C130 79 130 139 166 126V153Q166 167 152 167H63Q49 167 49 153Z" :fill="paint('blue')" :filter="paint('rim')" />
        <path d="M79 114l15 15 29-35" fill="none" stroke="#fff" stroke-width="12" stroke-linecap="round" stroke-linejoin="round" />
      </g>
      <g transform="rotate(10 258 108)">
        <path d="M200 139V117C163 129 163 69 200 82V57Q200 44 215 44H291Q307 44 307 60V139Q307 154 291 154H268C281 190 221 190 234 154H215Q200 154 200 139Z" fill="#076062" />
        <path d="M206 133V111C169 123 169 63 206 76V51Q206 38 221 38H297Q313 38 313 54V133Q313 148 297 148H274C287 184 227 184 240 148H221Q206 148 206 133Z" :fill="paint('teal')" :filter="paint('rim')" />
        <path d="M234 92l15 15 29-35" fill="none" stroke="#fff" stroke-width="12" stroke-linecap="round" stroke-linejoin="round" />
      </g>
      <g :filter="paint('lift')" :fill="paint('gold')">
        <path d="M132 27Q165 7 204 20L206 12Q207 7 213 11L235 34Q239 39 233 41L202 50Q197 51 199 44L200 38Q169 26 141 42Q126 47 128 34Q128 30 132 27Z" :filter="paint('rim')" />
        <path d="M225 170Q192 190 153 177L151 185Q150 190 144 186L122 163Q118 158 124 156L155 147Q160 146 158 153L157 159Q188 171 216 155Q231 150 229 163Q229 167 225 170Z" :filter="paint('rim')" />
      </g>
    </g>

    <!-- Network speed dial and status lights. -->
    <g v-else-if="cover === 12">
      <path fill="#a8dcff" d="M0 0H360V200H0Z" />
      <ellipse cx="182" cy="177" rx="150" ry="21" :fill="paint('shade')" />
      <rect x="55" y="125" width="251" height="56" rx="25" fill="#18378a" />
      <rect x="55" y="117" width="251" height="56" rx="25" :fill="paint('blue')" :filter="paint('rim')" />
      <path d="M72 124a108 108 0 0 1 216 0Z" :fill="paint('blue')" stroke="#1b3ca1" stroke-width="5" />
      <path d="M71 127a109 109 0 0 1 218 0v14H71Z" :fill="paint('blue')" :filter="paint('rim')" />
      <path d="M89 126a91 91 0 0 1 182 0Z" :fill="paint('cream')" stroke="#1a3095" stroke-width="5" />
      <g fill="none" stroke-width="16" stroke-linecap="round">
        <path d="M105 111q5-26 25-42" stroke="#24c68a" />
        <path d="M150 56q30-13 60 0" stroke="#ffbd1b" />
        <path d="M230 69q20 16 25 42" stroke="#fa5843" />
      </g>
      <g :filter="paint('lift')">
        <path d="M175 125L122 76Q119 70 125 72L188 102Q201 117 184 128Z" :fill="paint('red')" :filter="paint('rim')" />
        <circle cx="180" cy="116" r="17" :fill="paint('navy')" :filter="paint('rim')" />
        <circle cx="180" cy="115" r="7" :fill="paint('cream')" />
      </g>
      <rect x="83" y="145" width="101" height="11" rx="5" fill="#192f90" />
      <g v-for="x in [218, 242, 266]" :key="x">
        <circle :cx="x" cy="151" r="10" fill="#173aa3" />
        <circle :cx="x" cy="150" r="8" :fill="paint('green')" :filter="paint('rim')" />
      </g>
    </g>

    <!-- A zipped save sliding into a folder. -->
    <g v-else-if="cover === 13">
      <path fill="#c7bdff" d="M0 0H360V200H0Z" />
      <ellipse cx="176" cy="181" rx="145" ry="17" :fill="paint('shade')" />
      <path d="M62 54Q62 39 77 39H127L145 55H258Q276 55 276 74V158Q276 175 259 175H78Q62 175 62 159Z" :fill="paint('orange')" :filter="paint('rim')" />
      <g transform="rotate(-10 151 89)" :filter="paint('lift')">
        <rect x="89" y="19" width="127" height="130" rx="14" :fill="paint('cream')" :filter="paint('rim')" />
        <g v-for="k in 7" :key="k">
          <rect :x="k%2 ? 141 : 152" :y="11+8*k" width="11" height="8" rx="2" :fill="paint('wood')" />
        </g>
        <rect x="140" y="68" width="24" height="33" rx="7" :fill="paint('wood')" :filter="paint('rim')" />
        <rect x="146" y="83" width="12" height="10" rx="3" fill="#ffe3ab" />
      </g>
      <path d="M50 113Q46 97 63 97H245Q262 97 265 111L276 164Q279 181 260 181H83Q68 181 65 166Z" :fill="paint('gold')" :filter="paint('rim')" />
      <rect x="94" y="128" width="72" height="22" rx="8" :fill="paint('cream')" :filter="paint('rim')" />
      <g :filter="paint('lift')">
        <path d="M232 56Q232 45 243 45H260Q271 45 271 56V111H293Q304 111 298 121L261 164Q252 174 243 164L206 121Q199 111 211 111H232Z" :fill="paint('teal')" :filter="paint('rim')" />
      </g>
    </g>

    <!-- Two separate farm worlds. -->
    <g v-else-if="cover === 14">
      <path fill="#b8d6ff" d="M0 0H360V200H0Z" />
      <ellipse cx="174" cy="183" rx="153" ry="14" :fill="paint('shade')" />
      <g v-for="(pos, index) in ['translate(113 116)','translate(252 78) scale(.81)']" :key="pos" :transform="pos">
        <path d="M-80 0l11 38q5 21 69 21t70-21L80 0Z" :fill="paint('wood')" :filter="paint('rim')" />
        <ellipse cy="4" rx="81" ry="32" fill="#348239" />
        <ellipse cy="-3" rx="81" ry="31" :fill="paint('green')" :filter="paint('rim')" />
        <ellipse cx="1" cy="-2" rx="48" ry="15" :fill="paint('shade')" />
        <g :filter="paint('lift')">
          <rect x="-10" y="-57" width="21" height="55" rx="6" :fill="paint('wood')" :filter="paint('rim')" />
          <g v-if="index === 0">
            <circle cx="-20" cy="-44" r="26" :fill="paint('teal')" />
            <circle cx="21" cy="-45" r="27" :fill="paint('teal')" />
            <circle cy="-66" r="32" :fill="paint('green')" :filter="paint('rim')" />
            <circle cx="-22" cy="-53" r="10" :fill="paint('red')" />
            <circle cx="16" cy="-66" r="9" :fill="paint('red')" />
            <circle cx="27" cy="-39" r="8" :fill="paint('red')" />
          </g>
          <path v-else d="M-10-78Q0-99 11-78L33-48Q38-38 25-38L45-15Q50-6 36-6H-36Q-50-6-45-15L-25-38Q-38-38-33-48Z" :fill="paint('teal')" :filter="paint('rim')" />
        </g>
        <ellipse cx="-47" cy="8" rx="11" ry="9" :fill="paint('cream')" />
        <circle cx="38" cy="1" r="10" :fill="paint('green')" />
        <circle cx="50" cy="6" r="7" :fill="paint('green')" />
      </g>
      <path d="M148 21Q174 4 204 22M233 157Q273 177 301 141" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-dasharray="4 12" fill="none" />
    </g>

    <!-- Remote desktop, host avatar and pointer. -->
    <g v-else-if="cover === 15">
      <path fill="#ffc3d7" d="M0 0H360V200H0Z" />
      <ellipse cx="183" cy="182" rx="148" ry="15" :fill="paint('shade')" />
      <rect x="136" y="120" width="67" height="58" rx="9" :fill="paint('navy')" />
      <rect x="98" y="165" width="144" height="19" rx="9" :fill="paint('blue')" :filter="paint('rim')" />
      <rect x="53" y="20" width="231" height="137" rx="22" fill="#253179" />
      <rect x="59" y="15" width="231" height="136" rx="22" :fill="paint('blue')" :filter="paint('rim')" />
      <rect x="72" y="28" width="205" height="108" rx="12" :fill="paint('navy')" />
      <rect x="76" y="32" width="197" height="100" rx="9" :fill="paint('sky')" />
      <circle cx="166" cy="80" r="22" :fill="paint('cream')" :filter="paint('rim')" />
      <path d="M126 132Q128 105 166 105T206 132Z" :fill="paint('cream')" :filter="paint('rim')" />
      <path d="M142 69L137 46Q136 38 144 42L155 50L162 37Q166 30 170 37L177 50L189 42Q197 38 195 46L190 69Z" :fill="paint('gold')" :filter="paint('rim')" />
      <g transform="rotate(-14 259 140)" :filter="paint('lift')">
        <path d="M228 87L300 135Q309 143 298 146L274 149L286 177Q289 184 281 187L273 190Q266 193 263 186L250 156L232 171Q224 176 224 165L222 92Q222 85 228 87Z" fill="#624957" />
        <path d="M230 82L302 130Q311 138 300 141L276 144L288 172Q291 179 283 182L275 185Q268 188 265 181L252 151L234 166Q226 171 226 160L224 87Q224 80 230 82Z" :fill="paint('cream')" :filter="paint('rim')" />
      </g>
      <path d="M207 76l-9-6m27-6-3-10m20 13 6-9" stroke="#fff" stroke-width="5" stroke-linecap="round" />
    </g>

    <!-- Separate cabins, one place still available. -->
    <g v-else-if="cover === 16">
      <path fill="#fff0a8" d="M0 0H360V200H0Z" />
      <ellipse cx="180" cy="179" rx="162" ry="16" :fill="paint('shade')" />
      <ellipse cx="182" cy="161" rx="148" ry="24" fill="#43831e" />
      <ellipse cx="182" cy="154" rx="148" ry="22" :fill="paint('green')" :filter="paint('rim')" />
      <g v-for="(tone, index) in ['red', 'teal']" :key="tone" :transform="index === 0 ? 'translate(113 154)' : 'translate(247 154) scale(.86)'">
        <ellipse cy="-1" rx="75" ry="12" :fill="paint('shade')" />
        <path d="M-61-76L-6-125 56-72V-12Q56 0 44 0H-50Q-61 0-61-12Z" :fill="paint('wood')" />
        <path d="M-52-76L2-125 57-72V-12Q57 0 45 0H-41Q-52 0-52-12Z" :fill="paint('cream')" :filter="paint('rim')" />
        <path d="M-66-72L-8-128Q2-137 12-128L70-72" fill="none" stroke="#823c29" stroke-width="25" stroke-linejoin="round" stroke-linecap="round" />
        <path d="M-66-78L-8-134Q2-143 12-134L70-78" fill="none" :stroke="paint(tone)" stroke-width="25" stroke-linejoin="round" stroke-linecap="round" :filter="paint('rim')" />
        <circle cx="2" cy="-88" r="17" fill="#bc773d" />
        <circle cx="2" cy="-89" r="13" :fill="paint('sky')" />
        <path d="M-12-89H16M2-103V-75" stroke="#fff8dc" stroke-width="4" />
        <path d="M-21 0V-36A23 23 0 0 1 25-36V0Z" :fill="paint('wood')" :filter="paint('rim')" />
        <circle cx="14" cy="-24" r="5" :fill="paint('gold')" />
      </g>
      <g :filter="paint('lift')">
        <circle cx="184" cy="148" r="34" :fill="paint('blue')" :filter="paint('rim')" />
        <path d="M169 148H199M184 133V163" fill="none" stroke="white" stroke-width="10" stroke-linecap="round" />
      </g>
    </g>

    <!-- Overnight save, moon and rewind arrow. -->
    <g v-else-if="cover === 17">
      <path fill="#c2b6ff" d="M0 0H360V200H0Z" />
      <ellipse cx="179" cy="182" rx="134" ry="14" :fill="paint('shade')" />
      <path d="M121 22A76 76 0 1 0 224 123A83 83 0 0 1 121 22Z" :fill="paint('gold')" :filter="paint('rim')" />
      <path v-for="pos in ['translate(158 42)','translate(67 146) scale(.7)','translate(303 90) scale(.72)']" :key="pos" :transform="pos" d="M0-19L6-6 18 0 6 6 0 20-6 6-19 0-6-6Z" :fill="paint('gold')" :filter="paint('rim')" />
      <g :filter="paint('lift')">
        <circle cx="205" cy="111" r="72" :fill="paint('blue')" :filter="paint('rim')" />
        <circle cx="205" cy="111" r="58" :fill="paint('cream')" stroke="#233ba2" stroke-width="3" />
        <path v-for="i in 12" :key="i" :transform="'rotate(' + i * 30 + ' 205 111)'" d="M205 62v5" stroke="#a07a74" stroke-width="4" stroke-linecap="round" />
        <path d="M205 80V111L229 126" fill="none" stroke="#293868" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" />
        <circle cx="205" cy="111" r="8" :fill="paint('red')" />
      </g>
      <path d="M181 34Q244 9 280 64Q294 84 292 107Q291 124 275 116Q271 113 271 104Q268 48 207 49L219 60Q226 68 214 71L169 69Q160 68 161 60L169 17Q172 7 179 13L188 29Z" :fill="paint('teal')" :filter="paint('rim')" />
    </g>
    <AccessCovers v-else-if="cover >= 18 && cover <= 23" :cover="cover" :paint="paint" />
    <PlayCovers v-else-if="cover >= 24 && cover <= 29" :cover="cover" :paint="paint" />
    <KnownCovers v-else-if="cover >= 30 && cover <= 34" :cover="cover" :paint="paint" />
  </svg>
</template>
