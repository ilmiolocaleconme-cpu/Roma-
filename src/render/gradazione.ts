// Tono finale di tutta la scena (richiesta utente 2026-12-26: grafica più decisa). Si aggiunge in coda alla curva ACES di
// Three.js, quindi vale per terreno, piante, case, persone e acqua senza passate in più: poche operazioni per pixel.
// Va importato prima di creare qualunque materiale. Solo disegno. I numeri sono una scelta di disegno.
import * as THREE from "three";

export const GRADAZIONE = { /** quanto si staccano i colori */ saturazione: 1.07, /** 0 = curva di prima */ contrasto: 0.24 } as const;

const PRIMA = "color = ACESOutputMat * color;\n\treturn saturate( color );";
const DOPO = `color = saturate( ACESOutputMat * color );
	float luceG = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) );
	color = max( vec3( 0.0 ), mix( vec3( luceG ), color, ${GRADAZIONE.saturazione.toFixed(2)} ) );
	vec3 radice = sqrt( color ); // il contrasto lavora sui valori come li vede l'occhio
	radice = mix( radice, radice * radice * ( 3.0 - 2.0 * radice ), ${GRADAZIONE.contrasto.toFixed(2)} );
	color = radice * radice;
	float buio = ( 1.0 - luceG ) * ( 1.0 - luceG );
	color += vec3( -0.0015, 0.0010, 0.0065 ) * buio * smoothstep( 0.0, 0.03, luceG ); // ombre fredde
	color *= mix( vec3( 1.0 ), vec3( 1.012, 1.0, 0.985 ), smoothstep( 0.15, 0.75, luceG ) ); // luci calde
	return saturate( color );`;

const testo = THREE.ShaderChunk.tonemapping_pars_fragment;
if (testo.includes(PRIMA)) THREE.ShaderChunk.tonemapping_pars_fragment = testo.replace(PRIMA, DOPO);
else console.warn("gradazione: la curva ACES di Three.js è cambiata, resta il tono di prima");
