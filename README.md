# FParticles

A small, dependency-free particle engine for the web: tens of thousands of particles that wander, notice and gather into shapes. The simulation runs on the CPU; WebGL 2 only draws it.

On binlerce parçacığın dolaşıp şekillere dönüştüğü, bağımlılığı olmayan küçük bir web kütüphanesi. Her parçacığın konumunu motor hesaplar, WebGL 2 yalnızca çizer.

## Kullanım

`web/src` klasörünü projene kopyala. Derleme adımı yok. Tuvalin boyunu CSS ile ver.

```html
<canvas style="width: 100%; height: 100vh"></canvas>
<script type="module">
import { FParticles, shapes } from './src/fparticles.js';

const particles = new FParticles(document.querySelector('canvas'), { profile: 'hologram' });
particles.add('bicycle', shapes.bicycle);
particles.add('text', shapes.fromText('Merhaba'));
particles.morph('bicycle');
</script>
```

| Metot | Ne yapar |
|---|---|
| `add(ad, şekil)` | Şekil ekler: nokta dizisi, `{ points, spin }` ya da `(random, count) => ...` |
| `morph(ad)` | Şekle geçer |
| `scatter()` | Şekli bırakır, toz olur |
| `setProfile(profil)` | Profili ya da tek tek ayarları değiştirir (tane sayısı ve boyu kurulurken seçilir) |
| `setPalette(renkler)` | Renk skalasını değiştirir |
| `destroy()` | Çizimi durdurur, kaynakları bırakır |

Hazır şekiller: `bicycle`, `watch`, `airplane`, `guitar`, `butterfly`, `tree`, `logo`. Kendi şeklin için: `fromText`, `fromPath` (SVG yolu; yalnızca büyük harfli M L H V C Z), `fromPixels`.

## Profiller

| Profil | Görünüş |
|---|---|
| `smoke` | Termal renkli duman (varsayılan) |
| `hologram` | Camgöbeği ışık ve tarama çizgileri |
| `ink` | Kâğıtta dağılan mürekkep |
| `contour` | Topografik harita eğrileri |
| `firefly` | Karanlıkta yanıp sönen ışıklar |
| `kilim` | İlmek ilmek dokunan kumaş |
| `exposure` | Uzun pozlama: ışık izleri ve girdaplı geçiş |

Profiller yalnızca veridir; ayarların açıklaması `web/src/profiles.js` ve `web/src/engine.js` (TUNING) içinde.

## Bilinen sınırlar

- WebGL 2 gerekir. WebGL bağlamı kaybolursa çizim kendiliğinden geri gelmez.
- `fromPath` alanı olmayan bir yolda (tek çizgi gibi) sonsuz döngüye girer; boş nokta dizisi de desteklenmez.
- Hareketi azalt (`prefers-reduced-motion`) açıkken ayar değişikliği bir sonraki `morph` çağrısında görünür.
- Telefonlarda henüz denenmedi.

## Lisans

[MIT](LICENSE)
