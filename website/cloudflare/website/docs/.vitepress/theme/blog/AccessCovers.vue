<script setup lang="ts">
defineProps<{ cover: number, paint: (name: string) => string }>()
</script>

<template>
  <g>
    <!-- A repair spanner laid across the control panel. -->
    <g v-if="cover === 18">
      <path fill="#a5ebd6" d="M0 0H360V200H0Z" />
      <ellipse cx="175" cy="180" rx="153" ry="17" :fill="paint('shade')" />
      <g transform="rotate(-6 156 98)">
        <rect x="44" y="32" width="222" height="140" rx="23" fill="#202f8d" />
        <rect x="49" y="25" width="222" height="140" rx="23" :fill="paint('blue')" :filter="paint('rim')" />
        <rect x="61" y="60" width="198" height="94" rx="13" fill="#1a3e97" />
        <rect x="62" y="64" width="196" height="89" rx="12" :fill="paint('cream')" />
        <g v-for="(tone, i) in ['red', 'gold', 'green']" :key="tone" :transform="'translate(' + (75+21*i) + ' 44)'">
          <circle r="8.5" fill="#24439b" />
          <circle cy="-1" r="7" :fill="paint(tone)" :filter="paint('rim')" />
        </g>
        <rect x="142" y="40" width="100" height="8" rx="4" fill="#162c93" opacity=".58" />
        <rect x="80" y="82" width="52" height="51" rx="11" :fill="paint('sky')" :filter="paint('rim')" />
        <path d="M90 109l14-13q2-2 4 0l14 13M96 107v12h20v-12" fill="none" stroke="white" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" />
        <rect x="146" y="85" width="72" height="10" rx="5" fill="#8297c0" />
        <rect x="146" y="103" width="48" height="9" rx="4.5" fill="#b8c8dd" />
        <rect x="146" y="123" width="35" height="10" rx="5" :fill="paint('teal')" />
      </g>
      <g transform="translate(265 70) rotate(42)" :filter="paint('lift')">
        <path d="M-16 15v93a21 21 0 1 0 32 0V15Z" fill="#964227" transform="translate(2 5)" />
        <path d="M-16 15v93a21 21 0 1 0 32 0V15Z" :fill="paint('orange')" :filter="paint('rim')" />
        <rect x="-8" y="51" width="16" height="48" rx="8" fill="#b5451b" />
        <rect x="-7" y="54" width="14" height="45" rx="7" :fill="paint('gold')" />
        <circle cy="122" r="10" fill="#fff0ad" />
        <circle cy="122" r="8" :fill="paint('navy')" />
        <g v-for="layer in [0,1]" :key="layer" :transform="layer ? undefined : 'translate(2 5)'">
          <path d="M-38-2Q-38-22-23-32Q-17-36-17-28V-9L0 2 17-9V-28Q17-36 23-32Q38-22 38-2Q38 22 17 32V38Q17 44 10 44H-10Q-17 44-17 38V32Q-38 22-38-2Z" :fill="layer ? paint('cream') : '#6a6984'" :filter="layer ? paint('rim') : undefined" />
        </g>
        <path d="M-30-7q-4 17 11 28" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" />
      </g>
    </g>

    <!-- A package receiving a cloud download. -->
    <g v-else-if="cover === 19">
      <path fill="#b2deff" d="M0 0H360V200H0Z" />
      <ellipse cx="200" cy="181" rx="144" ry="16" :fill="paint('shade')" />
      <g transform="translate(0 7) rotate(-6 145 64)">
        <path d="M83 107a34 34 0 1 1 6-67 50 50 0 0 1 94-2 36 36 0 0 1 14 69Z" fill="#5099d0" />
        <path d="M83 100a34 34 0 1 1 6-67 50 50 0 0 1 94-2 36 36 0 0 1 14 69Z" :fill="paint('cream')" :filter="paint('rim')" />
        <path d="M98 38q10-21 35-22M61 62q3-10 13-14" stroke="white" stroke-width="7" stroke-linecap="round" fill="none" />
      </g>
      <path d="M117 107L198 86 265 96 301 76Q306 70 299 68L222 60Q215 59 210 65L198 86Z" :fill="paint('orange')" :filter="paint('rim')" />
      <path d="M114 109L192 84Q199 82 207 84L280 100 221 139Z" :fill="paint('wood')" />
      <path d="M114 109L192 84Q197 83 200 83V139Z" fill="#73322e" opacity=".7" />
      <g :filter="paint('lift')">
        <path d="M164 46Q164 36 175 36H192Q202 36 202 46V83H222Q232 83 225 92L191 128Q183 136 175 128L141 92Q134 83 144 83H164Z" fill="#163187" transform="translate(-4 5)" />
        <path d="M164 46Q164 36 175 36H192Q202 36 202 46V83H222Q232 83 225 92L191 128Q183 136 175 128L141 92Q134 83 144 83H164Z" :fill="paint('blue')" :filter="paint('rim')" />
        <path d="M174 68V50q0-5 6-5h7" stroke="#b5eaff" stroke-width="5" stroke-linecap="round" fill="none" />
      </g>
      <path d="M112 105L211 126V185L124 168Q115 166 115 158Z" :fill="paint('orange')" :filter="paint('rim')" />
      <path d="M211 126L281 100 279 151Q279 159 273 162L211 185Z" :fill="paint('wood')" :filter="paint('rim')" />
      <path d="M112 105L211 126 190 146Q186 150 180 149L91 130Q83 128 89 122Z" :fill="paint('gold')" :filter="paint('rim')" />
      <path d="M211 126L281 100 305 115Q312 120 304 124L245 146Q238 149 232 144Z" :fill="paint('gold')" :filter="paint('rim')" />
      <rect x="134" y="145" width="36" height="20" rx="5" transform="rotate(11 152 155)" :fill="paint('cream')" :filter="paint('rim')" />
      <path d="M64 117v9m13-6v16m-13 2v5" fill="none" stroke="#428add" stroke-width="6" stroke-linecap="round" />
    </g>

    <!-- Account verification: inset shield and a brass key. -->
    <g v-else-if="cover === 20">
      <path fill="#ffc5a9" d="M0 0H360V200H0Z" />
      <ellipse cx="177" cy="182" rx="139" ry="15" :fill="paint('shade')" />
      <g transform="rotate(-9 141 99)">
        <g v-for="layer in [0,1]" :key="layer" :transform="layer ? undefined : 'translate(-6 6)'">
          <path d="M63 55Q63 42 76 40Q102 36 132 16Q141 10 150 16Q180 36 206 40Q219 42 219 55V84Q219 139 151 176Q141 182 131 176Q63 139 63 84Z" :fill="layer ? paint('blue') : '#182877'" :filter="layer ? paint('rim') : undefined" />
        </g>
        <path d="M78 56Q113 48 141 30Q169 48 204 56V82Q204 127 141 162Q78 127 78 82Z" :fill="paint('sky')" stroke="#2049b9" stroke-width="3" :filter="paint('rim')" />
        <path d="M88 64Q116 57 141 41V150Q88 120 88 82Z" fill="#c3ffff" opacity=".25" />
        <g stroke-width="18" stroke-linejoin="round" stroke-linecap="round" fill="none">
          <path d="M108 99l22 23 46-50" stroke="#1d75bc" />
          <path d="M108 94l22 23 46-50" stroke="#fffefa" :filter="paint('rim')" />
        </g>
      </g>
      <g transform="translate(251 74) rotate(48)" :filter="paint('lift')">
        <g v-for="layer in [0,1]" :key="layer" :transform="layer ? undefined : 'translate(2 6)'">
          <path fill-rule="evenodd" d="M-13 38A41 41 0 1 1 13 38V78H30Q36 78 36 84V92Q36 98 30 98H13V108H32Q39 108 39 115V126Q39 133 32 133H-6Q-13 133-13 126ZM-18 0a18 18 0 1 0 36 0 18 18 0 1 0-36 0Z" :fill="layer ? paint('gold') : '#bf6411'" :filter="layer ? paint('rim') : undefined" />
        </g>
        <path d="M-31-4A31 31 0 0 1-8-31M-5 52V118" stroke="#fffaa9" stroke-width="5" fill="none" stroke-linecap="round" />
        <rect x="-19" y="39" width="38" height="14" rx="7" :fill="paint('gold')" :filter="paint('rim')" />
      </g>
      <path d="M293 16L297 26 307 30 297 34 293 44 289 34 279 30 289 26Z" fill="#fff9de" />
    </g>

    <!-- Perforated ticket with a padlock. -->
    <g v-else-if="cover === 21">
      <path fill="#c9c1ff" d="M0 0H360V200H0Z" />
      <ellipse cx="174" cy="180" rx="152" ry="16" :fill="paint('shade')" />
      <g transform="rotate(-12 161 97)">
        <g v-for="layer in [0,1]" :key="layer" :transform="layer ? undefined : 'translate(-4 6)'">
          <path d="M51 51Q51 34 68 34H255Q272 34 272 51V67Q272 74 266 76A18 18 0 0 0 266 110Q272 112 272 119V135Q272 152 255 152H68Q51 152 51 135V119Q51 112 57 110A18 18 0 0 0 57 76Q51 74 51 67Z" :fill="layer ? paint('orange') : '#a13d1d'" :filter="layer ? paint('rim') : undefined" />
        </g>
        <path d="M67 55Q67 48 74 48H178V138H74Q67 138 67 131V122A32 32 0 0 0 67 64Z" :fill="paint('gold')" :filter="paint('rim')" />
        <path d="M191 42V145" fill="none" stroke="#fff5bd" stroke-width="6" stroke-linecap="round" stroke-dasharray="8 10" />
        <path d="M214 60h31M214 76h21M214 92h25" fill="none" stroke="#ffe999" stroke-width="7" stroke-linecap="round" />
        <g :filter="paint('lift')">
          <path d="M124 60Q128 53 132 60L141 77 161 80Q170 81 164 88L150 102 153 120Q155 128 147 125L128 116 109 125Q101 129 103 120L106 102 92 88Q86 81 95 80L115 77Z" :fill="paint('cream')" :filter="paint('rim')" />
        </g>
      </g>
      <g transform="rotate(9 247 135)" :filter="paint('lift')">
        <path d="M216 121V97A31 31 0 0 1 278 97V121" fill="none" stroke="#2e295c" stroke-width="20" />
        <path d="M216 121V93A31 31 0 0 1 278 93V121" fill="none" :stroke="paint('navy')" stroke-width="17" :filter="paint('rim')" />
        <path d="M214 88q5-22 24-25" fill="none" stroke="#b4cef9" stroke-width="4" stroke-linecap="round" />
        <rect x="191" y="109" width="106" height="72" rx="19" fill="#104275" />
        <rect x="195" y="104" width="106" height="72" rx="19" :fill="paint('teal')" :filter="paint('rim')" />
        <path d="M206 122q0-8 11-8h16" stroke="#aafff8" stroke-width="4" fill="none" stroke-linecap="round" />
        <path d="M241 142a13 13 0 1 1 14 0l3 13q1 5-4 5h-13q-4 0-3-5Z" :fill="paint('navy')" stroke="#69e4d0" stroke-width="2" />
      </g>
    </g>

    <!-- A red service kit and a bevelled gear. -->
    <g v-else-if="cover === 22">
      <path fill="#ffeba0" d="M0 0H360V200H0Z" />
      <ellipse cx="180" cy="182" rx="158" ry="16" :fill="paint('shade')" />
      <g transform="rotate(-6 151 105)">
        <rect x="57" y="72" width="191" height="102" rx="21" fill="#901f2c" />
        <rect x="63" y="66" width="188" height="102" rx="19" :fill="paint('red')" :filter="paint('rim')" />
        <path d="M105 65V44Q105 26 123 26H180Q198 26 198 44V65" stroke="#231c38" stroke-width="21" fill="none" />
        <path d="M109 61V41Q109 23 127 23H178Q196 23 196 41V61" :stroke="paint('navy')" stroke-width="19" :filter="paint('rim')" fill="none" />
        <rect x="53" y="61" width="201" height="48" rx="15" fill="#85202b" />
        <rect x="56" y="54" width="201" height="49" rx="16" :fill="paint('red')" :filter="paint('rim')" />
        <path d="M68 74q1-9 11-9h59" fill="none" stroke="#ffc0ae" stroke-width="5" stroke-linecap="round" />
        <g v-for="x in [85,168]" :key="x">
          <rect :x="x-2" y="87" width="36" height="40" rx="8" fill="#7b2435" />
          <rect :x="x" y="82" width="33" height="40" rx="8" :fill="paint('gold')" :filter="paint('rim')" />
          <rect :x="x+6" y="99" width="21" height="8" rx="4" fill="#99401c" />
        </g>
        <rect x="86" y="139" width="84" height="10" rx="5" fill="#9b1c26" opacity=".6" />
        <rect x="87" y="141" width="82" height="9" rx="4.5" fill="#ff8174" opacity=".55" />
      </g>
      <g transform="translate(245 116) rotate(12)" :filter="paint('lift')">
        <g v-for="layer in [0,1]" :key="layer" :transform="layer ? undefined : 'translate(-5 6)'">
          <path d="M-7-62Q-13-62-13-56L-15-47Q-21-45-25-42L-34-48Q-39-52-44-47L-49-42Q-53-37-49-32L-42-24Q-46-19-47-13L-57-12Q-63-11-63-5V6Q-63 12-57 13L-47 14Q-45 20-42 25L-49 33Q-53 38-49 43L-43 49Q-38 53-33 49L-25 42Q-20 45-14 47L-13 57Q-12 63-6 63H6Q12 63 13 57L14 47Q20 45 25 42L33 49Q38 53 43 49L49 43Q53 38 49 33L42 25Q45 20 47 14L57 13Q63 12 63 6V-6Q63-12 57-13L47-14Q45-20 42-25L49-33Q53-38 49-43L43-49Q38-53 33-49L25-42Q20-45 14-47L13-57Q12-62 6-62Z" :fill="layer ? paint('sky') : '#174da6'" :filter="layer ? paint('rim') : undefined" />
        </g>
        <circle r="35" :fill="paint('blue')" :filter="paint('rim')" />
        <circle r="24" fill="#11286d" />
        <circle cy="3" r="19" :fill="paint('cream')" />
        <path d="M-31-24Q-24-33-15-36" fill="none" stroke="#ddffff" stroke-width="6" stroke-linecap="round" />
      </g>
    </g>

    <!-- Missing invitation: an open envelope and a raised question mark. -->
    <g v-else-if="cover === 23">
      <path fill="#ffc7de" d="M0 0H360V200H0Z" />
      <ellipse cx="180" cy="179" rx="153" ry="17" :fill="paint('shade')" />
      <g transform="rotate(-7 155 106)">
        <path d="M52 82Q52 74 63 68L140 16Q154 7 168 16L245 68Q256 74 256 82V157Q256 172 241 172H68Q52 172 52 157Z" :fill="paint('blue')" :filter="paint('rim')" />
        <path d="M61 79L150 23Q155 20 160 23L249 79 155 148Z" :fill="paint('navy')" />
        <g transform="rotate(13 155 105)">
          <rect x="77" y="30" width="155" height="112" rx="14" :fill="paint('cream')" :filter="paint('rim')" />
          <rect x="94" y="50" width="40" height="38" rx="8" :fill="paint('teal')" :filter="paint('rim')" />
          <path d="M106 72l7 6 12-16" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M148 57h59M148 74h40M95 102h104" fill="none" stroke="#849cc2" stroke-width="9" stroke-linecap="round" />
        </g>
        <path d="M53 77L151 134 255 77V158Q255 172 238 172H68Q53 172 53 157Z" :fill="paint('sky')" :filter="paint('rim')" />
        <path d="M56 158L139 110Q154 101 169 110L252 158Q252 171 237 171H70Q56 171 56 158Z" :fill="paint('blue')" :filter="paint('rim')" />
        <path d="M81 150l56-33" stroke="#b4e5ff" stroke-width="5" opacity=".75" stroke-linecap="round" />
      </g>
      <g transform="rotate(12 264 91)" :filter="paint('lift')">
        <g v-for="layer in [0,1]" :key="layer" :transform="layer ? undefined : 'translate(-4 5)'">
          <path d="M211 59C213 2 314 2 314 61C314 98 278 97 278 115C278 132 248 132 248 114C248 78 284 80 284 61C284 40 244 41 241 62C239 81 210 78 211 59Z" :fill="layer ? paint('red') : '#99252f'" :filter="layer ? paint('rim') : undefined" />
          <circle cx="263" cy="155" r="18" :fill="layer ? paint('red') : '#99252f'" :filter="layer ? paint('rim') : undefined" />
        </g>
        <path d="M222 51Q229 29 257 26M253 150q3-5 8-5" fill="none" stroke="#ffc4b5" stroke-width="5" stroke-linecap="round" />
      </g>
    </g>
  </g>
</template>
