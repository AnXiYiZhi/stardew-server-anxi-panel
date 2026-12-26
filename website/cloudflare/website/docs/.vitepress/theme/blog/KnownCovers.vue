<script setup lang="ts">
defineProps<{ cover: number, paint: (name: string) => string }>()
</script>

<template>
  <g>
    <!-- Display with a download tray and a pair of raised refresh arrows. -->
    <g v-if="cover === 30">
      <path fill="#b3dcff" d="M0 0H360V200H0Z" />
      <ellipse cx="178" cy="179" rx="157" ry="17" :fill="paint('shade')" />
      <path d="M129 124H182L191 175H120Z" :fill="paint('navy')" />
      <rect x="91" y="169" width="130" height="15" rx="8" fill="#141d60" />
      <rect x="94" y="165" width="130" height="15" rx="8" :fill="paint('blue')" :filter="paint('rim')" />
      <g transform="rotate(-4 158 83)">
        <rect x="42" y="24" width="220" height="134" rx="21" fill="#151f60" />
        <rect x="48" y="19" width="220" height="133" rx="21" :fill="paint('blue')" :filter="paint('rim')" />
        <rect x="61" y="31" width="181" height="101" rx="13" fill="#171e66" />
        <rect x="63" y="34" width="180" height="98" rx="11" :fill="paint('navy')" />
        <path d="M75 34H143L97 132H74Q63 132 63 121V46Q63 34 75 34Z" fill="#fff" opacity=".08" />
        <rect x="139" y="138" width="26" height="6" rx="3" :fill="paint('sky')" />
        <g :filter="paint('lift')">
          <path d="M116 54Q116 47 123 47H137Q144 47 144 54V77H156Q163 77 159 84L136 105Q130 111 124 105L101 84Q96 77 104 77H116Z" :fill="paint('gold')" :filter="paint('rim')" />
          <path d="M93 103V110Q93 118 101 118H159Q167 118 167 110V103" fill="none" stroke="#a4eaff" stroke-linecap="round" stroke-width="8" />
        </g>
      </g>
      <g transform="translate(248 111) rotate(6)" :filter="paint('lift')">
        <circle cy="4" r="65" fill="#104a4a" />
        <circle r="63" :fill="paint('teal')" :filter="paint('rim')" />
        <circle r="46" fill="#085354" />
        <circle cy="2" r="45" :fill="paint('navy')" />
        <g v-for="a in [0,180]" :key="a" :transform="'rotate(' + a + ')'">
          <path d="M-62-13A63 63 0 0 1 44-45L54-55Q60-60 62-51L66-16Q67-8 59-8L21-12Q14-13 19-20L28-29A41 41 0 0 0-40-8Q-42 2-53 0Q-64-2-62-13Z" :fill="paint('green')" :filter="paint('rim')" />
        </g>
        <path d="M-15 0L-5 11L16-12" fill="none" stroke="white" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" />
      </g>
    </g>

    <!-- Portable drive and clock with a counterclockwise rollback arrow. -->
    <g v-else-if="cover === 31">
      <path fill="#cbc0ff" d="M0 0H360V200H0Z" />
      <ellipse cx="182" cy="180" rx="156" ry="18" :fill="paint('shade')" />
      <g transform="rotate(-9 138 103)">
        <rect x="56" y="24" width="160" height="152" rx="28" fill="#a03614" />
        <rect x="62" y="17" width="160" height="152" rx="27" :fill="paint('orange')" :filter="paint('rim')" />
        <rect x="75" y="29" width="134" height="110" rx="20" fill="#aa3f16" />
        <rect x="76" y="32" width="132" height="107" rx="18" :fill="paint('cream')" />
        <circle cx="139" cy="84" r="46" fill="#80482e" />
        <circle cx="139" cy="86" r="45" :fill="paint('navy')" />
        <circle cx="139" cy="86" r="35" :fill="paint('sky')" :filter="paint('rim')" />
        <path d="M139 86L115 61Q126 50 147 52ZM139 86L158 114Q150 120 133 120Z" fill="#fff" opacity=".42" />
        <circle cx="139" cy="86" r="14" :fill="paint('cream')" :filter="paint('rim')" />
        <circle cx="139" cy="86" r="6" fill="#3c4773" />
        <path d="M188 54L169 100Q163 107 157 100Q154 97 157 90L173 53Z" :fill="paint('gold')" :filter="paint('rim')" />
        <circle cx="182" cy="53" r="12" :fill="paint('orange')" :filter="paint('rim')" />
        <g v-for="x in [86,99,112]" :key="x">
          <rect :x="x" y="145" width="7" height="15" rx="3.5" fill="#973417" />
        </g>
        <rect x="134" y="147" width="34" height="10" rx="5" :fill="paint('green')" :filter="paint('rim')" />
      </g>
      <g transform="translate(233 116)" :filter="paint('lift')">
        <circle cy="4" r="65" fill="#19237c" />
        <circle r="65" :fill="paint('blue')" :filter="paint('rim')" />
        <circle r="51" :fill="paint('cream')" stroke="#202e7e" stroke-width="4" />
        <path v-for="i in 12" :key="i" :transform="'rotate(' + i * 30 + ')'" d="M0-43V-39" stroke="#9a7473" stroke-width="4" stroke-linecap="round" />
        <path d="M-24 14L0 0V-29" fill="none" stroke="#283264" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" />
        <circle r="8" :fill="paint('red')" :filter="paint('rim')" />
        <path d="M83-15A85 85 0 0 0-42-74L-46-85Q-50-96-57-86L-79-51Q-84-43-75-42L-34-38Q-25-38-28-47L-32-56A65 65 0 0 1 63-11Q65 0 76-2Q86-4 83-15Z" :fill="paint('teal')" :filter="paint('rim')" />
      </g>
    </g>

    <!-- Arched country mailbox with its raised flag and sealed letter. -->
    <g v-else-if="cover === 32">
      <path fill="#aff0d9" d="M0 0H360V200H0Z" />
      <ellipse cx="180" cy="180" rx="157" ry="16" :fill="paint('shade')" />
      <ellipse cx="172" cy="168" rx="130" ry="18" fill="#3a842a" />
      <ellipse cx="172" cy="164" rx="130" ry="18" :fill="paint('green')" :filter="paint('rim')" />
      <ellipse cx="155" cy="163" rx="66" ry="12" :fill="paint('shade')" />
      <rect x="131" y="99" width="42" height="71" rx="10" fill="#78301d" />
      <rect x="138" y="99" width="39" height="69" rx="9" :fill="paint('wood')" :filter="paint('rim')" />
      <path d="M147 157V126M154 135v9" fill="none" stroke="#7d311c" stroke-linecap="round" stroke-width="4" opacity=".55" />
      <rect x="66" y="107" width="180" height="18" rx="9" :fill="paint('wood')" :filter="paint('rim')" />
      <path d="M65 99V71Q65 24 112 24H197Q249 24 249 76V99Q249 114 234 114H80Q65 114 65 99Z" :fill="paint('red')" :filter="paint('rim')" />
      <path d="M76 69Q79 34 114 34H173" fill="none" stroke="#ffdad0" stroke-opacity=".55" stroke-width="7" stroke-linecap="round" />
      <path d="M147 103V74A51 51 0 0 1 249 74V103Q249 115 237 115H159Q147 115 147 103Z" fill="#ae2328" />
      <path d="M156 100V74A42 42 0 0 1 240 74V100Q240 106 233 106H163Q156 106 156 100Z" :fill="paint('cream')" :filter="paint('rim')" />
      <rect x="167" y="64" width="61" height="15" rx="7.5" fill="#8d524d" />
      <rect x="168" y="66" width="59" height="12" rx="6" fill="#391f33" />
      <g :filter="paint('lift')">
        <rect x="113" y="13" width="12" height="77" rx="6" :fill="paint('navy')" />
        <rect x="84" y="11" width="41" height="26" rx="7" :fill="paint('gold')" :filter="paint('rim')" />
        <circle cx="119" cy="86" r="14" :fill="paint('gold')" :filter="paint('rim')" />
        <circle cx="119" cy="86" r="6" :fill="paint('wood')" />
      </g>
      <g v-for="(tone,i) in ['teal','green','green']" :key="i" :transform="['translate(94 154) rotate(-8)','translate(87 158) rotate(-42) scale(.86)','translate(101 159) rotate(39) scale(.82)'][i]">
        <ellipse cy="-15" rx="12" ry="25" :fill="paint(tone)" :filter="paint('rim')" />
      </g>
      <g transform="translate(245 139) rotate(10)" :filter="paint('lift')">
        <rect x="-62" y="-36" width="125" height="81" rx="13" fill="#cd8064" />
        <rect x="-62" y="-40" width="125" height="80" rx="12" :fill="paint('cream')" :filter="paint('rim')" />
        <path d="M-56 32L-14-5H14L57 32" fill="none" stroke="#d8a684" stroke-width="3" />
        <path d="M-61-28Q-60-39-50-39H50Q62-39 62-28L11 13Q1 21-10 13Z" fill="#b87651" />
        <path d="M-62-31Q-60-40-50-40H50Q60-40 62-31L11 8Q1 16-10 8Z" :fill="paint('cream')" :filter="paint('rim')" />
        <path d="M0 19C-40-3-13-23 0-9C14-23 40-3 0 19Z" :fill="paint('red')" :filter="paint('rim')" />
      </g>
    </g>

    <!-- A festival date, bunting and crescent moon. -->
    <g v-else-if="cover === 33">
      <path fill="#ffc5da" d="M0 0H360V200H0Z" />
      <ellipse cx="181" cy="179" rx="158" ry="18" :fill="paint('shade')" />
      <g transform="rotate(6 205 100)">
        <rect x="115" y="30" width="177" height="146" rx="22" fill="#4e217e" />
        <rect x="120" y="25" width="177" height="145" rx="21" :fill="paint('lilac')" :filter="paint('rim')" />
        <rect x="131" y="58" width="155" height="104" rx="14" fill="#b9736b" />
        <rect x="131" y="52" width="155" height="104" rx="14" :fill="paint('cream')" :filter="paint('rim')" />
        <rect x="120" y="24" width="177" height="46" rx="14" :fill="paint('red')" :filter="paint('rim')" />
        <g v-for="x in [158,209,260]" :key="x">
          <circle :cx="x" cy="45" r="12" fill="#952a40" />
          <rect :x="x-8" y="9" width="16" height="41" rx="8" :fill="paint('navy')" :filter="paint('rim')" />
        </g>
        <g v-for="(pos,i) in ['translate(160 94)','translate(193 94)','translate(226 94)','translate(259 94)','translate(160 128)','translate(193 128)','translate(226 128)','translate(259 128)']" :key="pos" :transform="pos">
          <path v-if="i === 6" d="M0 16C-35-7-11-20 0-9C12-20 35-7 0 16Z" :fill="paint('red')" :filter="paint('rim')" />
          <rect v-else x="-10" y="-10" width="20" height="20" rx="6" :fill="paint(i === 3 ? 'teal' : 'sky')" :filter="paint('rim')" />
        </g>
      </g>
      <g :filter="paint('lift')">
        <path d="M38 19Q88 60 152 28" fill="none" stroke="#694c90" stroke-width="5" stroke-linecap="round" />
        <g v-for="(tone,i) in ['blue','gold','teal']" :key="tone" :transform="['translate(58 32) rotate(25)','translate(93 40) rotate(4)','translate(128 37) rotate(-13)'][i]">
          <path d="M-14-3H14Q18-3 16 2L4 27Q0 34-4 27L-16 2Q-18-3-14-3Z" :fill="paint(tone)" :filter="paint('rim')" />
        </g>
      </g>
      <g :filter="paint('lift')">
        <path d="M97 78A56 56 0 1 0 170 148Q173 140 165 143A56 56 0 0 1 104 84Q105 75 97 78Z" :fill="paint('gold')" :filter="paint('rim')" />
        <path d="M67 132Q68 107 86 97" fill="none" stroke="#fff5b5" stroke-width="6" stroke-linecap="round" opacity=".75" />
        <path v-for="pos in ['translate(129 101) rotate(-10)','translate(306 111) scale(.62)','translate(55 67) scale(.44)']" :key="pos" :transform="pos" d="M-4-18Q0-26 4-18L9-8 20-6Q28-5 22 1L14 9 16 20Q17 26 11 23L0 17-11 23Q-17 26-16 20L-14 9-22 1Q-28-5-20-6L-9-8Z" :fill="paint('gold')" :filter="paint('rim')" />
      </g>
    </g>

    <!-- Brass-bound wooden chest and a protective shield. -->
    <g v-else-if="cover === 34">
      <path fill="#ffe69f" d="M0 0H360V200H0Z" />
      <ellipse cx="181" cy="178" rx="155" ry="18" :fill="paint('shade')" />
      <g transform="rotate(-4 149 104)">
        <rect x="48" y="67" width="195" height="102" rx="18" fill="#72301b" />
        <rect x="55" y="69" width="192" height="95" rx="17" :fill="paint('wood')" :filter="paint('rim')" />
        <path d="M46 83V71Q46 20 96 20H195Q246 20 246 71V83Z" fill="#843115" />
        <path d="M53 77V69Q53 17 103 17H197Q247 17 247 69V77Z" :fill="paint('wood')" :filter="paint('rim')" />
        <path d="M62 47H241M56 123H237" stroke="#78280c" stroke-width="5" opacity=".57" />
        <path d="M66 53H236M58 128H236" stroke="#ffd399" stroke-width="3" opacity=".44" />
        <g v-for="x in [71,194]" :key="x" :transform="'translate(' + x + ' 0)'">
          <path d="M0 163V61Q0 30 21 17H47Q24 31 24 61V163Z" :fill="paint('gold')" :filter="paint('rim')" />
          <circle v-for="y in [60,109,143]" :key="y" cx="12" :cy="y" r="5" :fill="paint('wood')" />
        </g>
        <rect x="45" y="73" width="205" height="22" rx="7" fill="#ab4b0e" />
        <rect x="47" y="69" width="205" height="20" rx="7" :fill="paint('gold')" :filter="paint('rim')" />
        <rect x="50" y="153" width="193" height="16" rx="8" :fill="paint('gold')" :filter="paint('rim')" />
        <g :filter="paint('lift')">
          <path d="M124 89V74A18 18 0 0 1 160 74V89" fill="none" :stroke="paint('cream')" stroke-width="12" :filter="paint('rim')" />
          <rect x="111" y="80" width="62" height="57" rx="12" :fill="paint('gold')" :filter="paint('rim')" />
          <path d="M137 110A10 10 0 1 1 147 110L151 124H133Z" fill="#542123" />
        </g>
      </g>
      <g transform="translate(255 120) rotate(10)" :filter="paint('lift')">
        <path d="M0-68Q22-53 55-50Q61-49 61-42V-9Q61 42 4 69Q0 71-4 69Q-61 42-61-9V-42Q-61-49-55-50Q-22-53 0-68Z" fill="#126344" />
        <path d="M0-72Q22-57 55-54Q61-53 61-46V-13Q61 38 4 65Q0 67-4 65Q-61 38-61-13V-46Q-61-53-55-54Q-22-57 0-72Z" :fill="paint('green')" :filter="paint('rim')" />
        <path d="M0-56Q23-43 47-41V-13Q47 26 0 51Q-47 26-47-13V-41Q-23-43 0-56Z" :fill="paint('teal')" :filter="paint('rim')" />
        <path d="M0-53Q20-42 44-39V-13Q44 26 0 48Z" fill="#005e59" opacity=".23" />
        <path d="M-25-5L-7 13L25-21" fill="none" stroke="#fff" stroke-width="14" stroke-linejoin="round" stroke-linecap="round" :filter="paint('rim')" />
      </g>
    </g>
  </g>
</template>
