<script setup lang="ts">
defineProps<{ cover: number, paint: (name: string) => string }>()

const ticket = 'M86 45H274Q291 45 291 62V78Q291 83 285 84C266 87 266 113 285 116Q291 117 291 122V138Q291 155 274 155H86Q69 155 69 138V122Q69 117 75 116C94 113 94 87 75 84Q69 83 69 78V62Q69 45 86 45Z'
const refresh = 'M40 88C50 43 88 16 147 15L146 7Q146 2 153 4L190 21Q197 25 191 31L159 57Q152 62 151 53L150 43Q87 43 67 96C61 112 36 107 40 88Z'
const controller = 'M107 52C80 49 65 64 55 91C46 116 38 155 55 171C73 188 92 166 109 148Q116 141 130 141H222Q236 141 243 148C260 166 279 188 297 171C314 155 306 116 297 91C287 64 272 49 245 52Q175 59 107 52Z'
const folder = 'M61 67Q57 50 77 50H237Q256 50 253 68L242 157Q240 174 220 174H72Q53 174 52 157Z'
const piece = 'M67 60Q67 46 81 46H118C104 5 175 5 161 46H197Q211 46 211 60V87C251 73 251 137 211 123V159Q211 173 197 173H157C173 132 105 132 121 173H81Q67 173 67 159V126C110 141 110 74 67 89Z'
const disk = 'M95 15H210Q218 15 224 21L244 41Q249 46 249 55V159Q249 177 231 177H95Q77 177 77 159V33Q77 15 95 15Z'
const warning = 'M242 80Q253 61 266 80L317 161Q327 179 307 179H201Q181 179 191 161Z'
</script>

<template>
  <g>
    <!-- A notched invitation ticket between two update arrows. -->
    <g v-if="cover === 24">
      <path fill="#a9e4ff" d="M0 0H360V200H0Z" />
      <ellipse cx="181" cy="180" rx="139" ry="16" :fill="paint('shade')" />
      <g transform="rotate(-8 180 100)">
        <path :d="ticket" transform="translate(-3 7)" fill="#b95806" />
        <path :d="ticket" :fill="paint('gold')" :filter="paint('rim')" />
        <rect x="103" y="58" width="104" height="84" rx="18" fill="#ce6907" opacity=".65" />
        <rect x="103" y="61" width="104" height="82" rx="18" :fill="paint('orange')" />
        <g :filter="paint('lift')">
          <path d="M148 75Q155 61 162 75L169 88L185 91Q196 93 188 102L176 114L178 129Q179 140 169 135L155 128L140 135Q130 139 132 128L134 114L122 102Q114 93 125 91L141 88Z" :fill="paint('cream')" :filter="paint('rim')" />
        </g>
        <path d="M222 55V146" stroke="#c0700e" stroke-dasharray="6 10" stroke-linecap="round" stroke-width="5" />
        <g :fill="paint('cream')">
          <rect v-for="i in 3" :key="i" x="237" :y="56 + i * 19" width="24" height="10" rx="5" />
        </g>
      </g>
      <g v-for="turn in [0,180]" :key="turn" :transform="'rotate(' + turn + ' 180 100)'" :filter="paint('lift')">
        <path :d="refresh" transform="translate(-2 4)" fill="#218245" />
        <path :d="refresh" :fill="paint('green')" :filter="paint('rim')" />
        <path d="M64 58Q85 30 128 25" fill="none" stroke="#f7ffd0" stroke-linecap="round" stroke-width="4" opacity=".65" />
      </g>
    </g>

    <!-- Wireless gamepad with recessed sticks, D-pad and four action buttons. -->
    <g v-else-if="cover === 25">
      <path fill="#c9bdff" d="M0 0H360V200H0Z" />
      <ellipse cx="176" cy="181" rx="154" ry="16" :fill="paint('shade')" />
      <g transform="rotate(-3 176 110)">
        <rect v-for="x in [78,218]" :key="x" :x="x" y="46" width="56" height="26" rx="13" :fill="paint('navy')" />
        <path :d="controller" fill="#78627a" transform="translate(-2 8)" />
        <path :d="controller" :fill="paint('cream')" :filter="paint('rim')" />
        <path d="M62 102Q76 58 100 60" stroke="#fff" stroke-linecap="round" stroke-width="6" fill="none" opacity=".8" />
        <path d="M89 74Q89 69 94 69H103Q108 69 108 74V84H119Q124 84 124 89V98Q124 103 119 103H108V114Q108 119 103 119H94Q89 119 89 114V103H78Q73 103 73 98V89Q73 84 78 84H89Z" :fill="paint('navy')" :filter="paint('lift')" />
        <rect x="161" y="77" width="30" height="12" rx="6" :fill="paint('sky')" :filter="paint('rim')" />
        <g v-for="x in [140,212]" :key="x" :transform="'translate(' + x + ' 123)'">
          <circle r="23" fill="#c3a294" />
          <circle r="20" fill="#161933" />
          <circle cx="1" cy="-5" r="18" :fill="paint('navy')" :filter="paint('rim')" />
          <path d="M-11-11Q-6-19 5-17" fill="none" stroke="#9cafdb" stroke-width="3" stroke-linecap="round" />
        </g>
        <g :filter="paint('lift')">
          <circle v-for="(color, i) in ['gold','red','green','blue']" :key="color" cx="253" cy="74" r="11" :transform="'rotate(' + i * 90 + ' 253 93)'" :fill="paint(color)" :filter="paint('rim')" />
        </g>
      </g>
      <g :filter="paint('lift')" transform="translate(170 0)">
        <path d="M-39 28Q0-5 39 28M-23 44Q0 25 23 44" fill="none" :stroke="paint('blue')" stroke-width="13" stroke-linecap="round" />
        <circle cy="57" r="8" :fill="paint('blue')" :filter="paint('rim')" />
      </g>
    </g>

    <!-- A save folder with a question under the magnifying glass. -->
    <g v-else-if="cover === 26">
      <path fill="#aff0d8" d="M0 0H360V200H0Z" />
      <ellipse cx="180" cy="178" rx="159" ry="18" :fill="paint('shade')" />
      <g transform="rotate(-5 152 100)">
        <path d="M45 42Q45 22 65 22H111Q120 22 127 30L138 43H220Q238 43 238 61V149Q238 171 218 171H68Q48 171 48 149Z" :fill="paint('orange')" :filter="paint('rim')" />
        <rect x="61" y="55" width="171" height="102" rx="10" fill="#cd6720" />
        <rect x="64" y="54" width="161" height="99" rx="11" :fill="paint('cream')" />
        <rect x="71" y="63" width="161" height="95" rx="11" fill="#fff" />
        <path :d="folder" fill="#d66808" transform="translate(-2 32) scale(1 .84)" />
        <path :d="folder" :fill="paint('gold')" :filter="paint('rim')" transform="translate(0 27) scale(1 .84)" />
        <rect x="79" y="90" width="51" height="14" rx="7" :fill="paint('cream')" :filter="paint('rim')" />
      </g>
      <g :filter="paint('lift')">
        <g transform="rotate(-42 226 86)">
          <rect x="215" y="135" width="22" height="38" rx="7" :fill="paint('navy')" />
          <rect x="209" y="154" width="34" height="64" rx="16" :fill="paint('lilac')" :filter="paint('rim')" />
          <path d="M218 166V194" stroke="#f6d5ff" opacity=".6" stroke-width="4" stroke-linecap="round" />
        </g>
        <circle cx="223" cy="91" r="68" fill="#035761" />
        <circle cx="226" cy="85" r="68" :fill="paint('teal')" :filter="paint('rim')" />
        <circle cx="226" cy="85" r="53" fill="#06427c" />
        <circle cx="226" cy="88" r="50" :fill="paint('sky')" />
        <path d="M186 80Q192 55 215 48" stroke="white" opacity=".68" stroke-width="6" stroke-linecap="round" fill="none" />
        <g :filter="paint('lift')" transform="rotate(7 226 88)">
          <path d="M207 73C212 47 254 54 245 78C240 90 226 87 226 100" stroke="white" stroke-width="14" stroke-linecap="round" fill="none" />
          <circle cx="226" cy="119" r="8" fill="white" />
        </g>
      </g>
    </g>

    <!-- Duplicate the address from the clipboard. -->
    <g v-else-if="cover === 27">
      <path fill="#ffcfb9" d="M0 0H360V200H0Z" />
      <ellipse cx="179" cy="181" rx="146" ry="15" :fill="paint('shade')" />
      <g transform="rotate(-9 134 100)">
        <rect x="65" y="27" width="145" height="151" rx="20" fill="#172683" />
        <rect x="70" y="21" width="145" height="151" rx="20" :fill="paint('blue')" :filter="paint('rim')" />
        <rect x="84" y="38" width="116" height="121" rx="10" :fill="paint('cream')" :filter="paint('rim')" />
        <g :filter="paint('lift')">
          <path d="M111 45Q104 45 104 38V29Q104 21 112 21H126C129 0 156 0 159 21H173Q181 21 181 29V38Q181 45 173 45Z" :fill="paint('gold')" :filter="paint('rim')" />
          <circle cx="143" cy="21" r="6" fill="#a75713" />
        </g>
        <g v-for="i in 3" :key="i" :transform="'translate(108 ' + (39+i*29) + ')'">
          <rect x="-12" y="-11" width="22" height="22" rx="7" :fill="paint('teal')" :filter="paint('rim')" />
          <path d="M-6 0l4 4 7-8" stroke="white" stroke-width="3.8" stroke-linecap="round" stroke-linejoin="round" fill="none" />
          <rect x="20" y="-5" width="57" height="10" rx="5" fill="#839fd7" />
        </g>
      </g>
      <g transform="rotate(10 234 110)" :filter="paint('lift')">
        <rect x="171" y="39" width="104" height="119" rx="16" :fill="paint('sky')" :filter="paint('rim')" />
        <rect x="189" y="59" width="104" height="119" rx="16" fill="#afa6bc" />
        <rect x="192" y="54" width="104" height="119" rx="16" :fill="paint('cream')" :filter="paint('rim')" />
        <rect x="207" y="75" width="47" height="12" rx="6" :fill="paint('blue')" />
        <rect v-for="i in 3" :key="i" x="207" :y="82 + i * 17" :width="i === 3 ? 48 : 71" height="8" rx="4" fill="#9eb8ec" />
        <circle cx="279" cy="143" r="31" :fill="paint('green')" :filter="paint('rim')" />
        <path d="M265 142l10 10 18-21" stroke="white" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" fill="none" />
      </g>
    </g>

    <!-- Inspect the purple mod tile. -->
    <g v-else-if="cover === 28">
      <path fill="#ffe49b" d="M0 0H360V200H0Z" />
      <ellipse cx="187" cy="180" rx="153" ry="17" :fill="paint('shade')" />
      <g transform="rotate(-9 143 102)">
        <path :d="piece" transform="translate(-7 5)" fill="#512289" />
        <path :d="piece" :fill="paint('lilac')" :filter="paint('rim')" />
        <path d="M75 70V60Q75 53 84 53H104M127 31Q133 21 146 24" stroke="#f3d5ff" opacity=".78" stroke-width="5" stroke-linecap="round" fill="none" />
      </g>
      <g :filter="paint('lift')">
        <g transform="rotate(-48 225 92)">
          <rect x="214" y="135" width="22" height="38" rx="6" :fill="paint('navy')" />
          <rect x="208" y="151" width="34" height="67" rx="16" :fill="paint('teal')" :filter="paint('rim')" />
          <path d="M216 162V194" stroke="#dcffed" opacity=".6" stroke-width="4" stroke-linecap="round" />
        </g>
        <circle cx="222" cy="96" r="64" fill="#a64a0a" />
        <circle cx="225" cy="90" r="64" :fill="paint('orange')" :filter="paint('rim')" />
        <circle cx="225" cy="90" r="50" fill="#a64a0a" />
        <circle cx="225" cy="93" r="48" :fill="paint('sky')" />
        <path d="M186 83Q193 61 215 55" stroke="#fff" opacity=".75" stroke-width="6" stroke-linecap="round" fill="none" />
        <path d="M217 68Q217 62 223 62H229Q235 62 235 68V93H246Q256 93 250 101L232 119Q226 125 220 119L202 101Q196 93 205 93H217Z" :fill="paint('cream')" :filter="paint('lift')" />
      </g>
    </g>

    <!-- A floppy disk and a thick warning badge. -->
    <g v-else-if="cover === 29">
      <path fill="#a9dbff" d="M0 0H360V200H0Z" />
      <ellipse cx="187" cy="183" rx="147" ry="15" :fill="paint('shade')" />
      <g transform="rotate(-7 165 92)">
        <path :d="disk" transform="translate(-7 5)" fill="#172783" />
        <path :d="disk" :fill="paint('blue')" :filter="paint('rim')" />
        <path d="M107 15H213V65Q213 77 201 77H119Q107 77 107 65Z" fill="#111f68" />
        <path d="M112 15H210V62Q210 72 200 72H122Q112 72 112 62Z" :fill="paint('cream')" :filter="paint('rim')" />
        <rect x="173" y="24" width="21" height="38" rx="5" :fill="paint('navy')" />
        <rect x="101" y="90" width="122" height="82" rx="11" fill="#152c93" />
        <rect x="103" y="93" width="118" height="78" rx="10" :fill="paint('cream')" :filter="paint('rim')" />
        <path d="M103 109V103Q103 93 113 93H211Q221 93 221 103V109Z" :fill="paint('teal')" />
        <rect v-for="i in 3" :key="i" x="116" :y="109 + i * 14" :width="i === 3 ? 55 : 86" height="6" rx="3" fill="#7d9ec9" />
        <rect x="84" y="150" width="11" height="12" rx="3" fill="#111f68" />
        <path d="M85 53V33Q85 22 97 22" fill="none" stroke="#b6e7ff" stroke-linecap="round" stroke-width="4" opacity=".6" />
      </g>
      <g :filter="paint('lift')">
        <path :d="warning" transform="translate(-3 5)" fill="#b0520b" />
        <path :d="warning" :fill="paint('gold')" :filter="paint('rim')" />
        <path d="M207 151L246 89Q252 78 258 84" fill="none" stroke="#fff9cd" opacity=".75" stroke-linecap="round" stroke-width="5" />
        <rect x="245" y="99" width="18" height="43" rx="9" :fill="paint('navy')" :filter="paint('rim')" />
        <circle cx="254" cy="158" r="10" :fill="paint('navy')" :filter="paint('rim')" />
      </g>
    </g>
  </g>
</template>
