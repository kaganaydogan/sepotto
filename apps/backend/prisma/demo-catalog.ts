/**
 * Örnek vitrin (karar #111): `pnpm db:demo` bu ürünleri yayında ilan olarak kurar, `pnpm db:demo:history` geçmiş ilanlarda aynı ürünleri
 * kullanır. Fotoğraflar `demo-photos/<photo>.jpg` (kaynak ve lisans: docs/GORSEL-KAYNAKLARI.md); her fotoğraf yayında yalnız bir ilandadır.
 */
export interface CatalogItem {
  photo: string;
  category: string;
  title: string;
  description: string;
  price: number;
  condition: 'NEW' | 'USED';
  brand?: string;
  /** Kategorinin özel alanları (beden, numara) */
  attributes?: Record<string, string | number>;
}

/** Sitenin kendi ürün adları: gerçek bir markanın adı kullanılmaz */
const PHONE = 'Sepotto Mobil';
const HOME = 'Sepotto Ev';
const WEAR = 'Sepotto Giyim';
const SPORT = 'Sepotto Spor';
const HAND = 'El yapımı';

type Extra = Pick<CatalogItem, 'brand' | 'attributes'>;
const make =
  (condition: 'NEW' | 'USED') =>
  (category: string, photo: string, title: string, price: number, description: string, extra: Extra = {}): CatalogItem => ({
    category,
    photo,
    title,
    price,
    description,
    condition,
    ...extra,
  });
const fresh = make('NEW');
const used = make('USED');
const size = (beden: string) => ({ attributes: { beden } });
const shoe = (numara: number) => ({ attributes: { numara } });

export const CATALOG: CatalogItem[] = [
  // Elektronik
  used(
    'Telefon',
    'telefon-renkli',
    'Akıllı telefon, 128 GB, kutulu',
    18900,
    'Pil sağlığı %92. Ekranında ve kasasında çizik yok, ilk günden beri kılıfla kullanıldı. Kutusu, kablosu ve faturası duruyor.',
    { brand: PHONE },
  ),
  used(
    'Telefon',
    'telefon-beyaz',
    'Beyaz akıllı telefon, 64 GB',
    6400,
    'Kılıfla kullanıldı, arkasında ve ekranında çizik yok. Şarj aletiyle birlikte verilir.',
    { brand: PHONE },
  ),
  fresh(
    'Telefon',
    'telefon-yesil',
    'Akıllı telefon, 256 GB, gümüş',
    32500,
    'Kapalı kutu, açılmamış ürün. İki yıl garantili, faturasıyla gönderilir.',
    { brand: PHONE },
  ),
  used(
    'Telefon',
    'telefon-golge',
    'İnce çerçeveli akıllı telefon, 128 GB',
    13750,
    'Bir yıl kullanıldı, bütün özellikleri çalışıyor. Ekran koruyucusu yeni takıldı, yedek kılıfı hediye.',
    { brand: PHONE },
  ),
  used(
    'Telefon',
    'telefon-masa',
    'Akıllı telefon ve kablosuz kulaklık',
    21900,
    'Telefon ve kulaklık birlikte satılıyor, ayrılmaz. İkisi de sorunsuz, kutuları duruyor.',
    { brand: PHONE },
  ),
  used(
    'Bilgisayar',
    'laptop-gri',
    'İnce dizüstü bilgisayar, 16 GB RAM',
    27900,
    '512 GB SSD, 13 inç ekran. Pil bir iş gününü çıkarıyor. Alüminyum kasasında vuruk yok, şarj aleti orijinal.',
  ),
  used(
    'Bilgisayar',
    'laptop-ahsap',
    'Dizüstü bilgisayar, 15 inç, 512 GB',
    24500,
    'Ofiste masa üstünde kullanıldı. Klavyesi ve ekranı tertemiz, işletim sistemi yeni kuruldu.',
  ),
  fresh(
    'Bilgisayar',
    'monitor-genis',
    'Kavisli geniş ekran monitör, 34 inç',
    14200,
    'Kapalı kutu. 144 Hz, yüksekliği ayarlanabilir ayak. Ergonomik klavye ve fare fotoğraf içindir, fiyata dahil değildir.',
  ),
  fresh(
    'Bilgisayar',
    'monitor-masa',
    'İnce çerçeveli monitör, 27 inç',
    7450,
    'QHD çözünürlük, göz yormayan mat ekran. HDMI ve USB-C girişi var, bağlantı kablosu kutudan çıkar.',
  ),
  fresh(
    'Tablet',
    'tablet-siyah',
    'Tablet, 10 inç, 64 GB, siyah',
    6900,
    'Ders notu almak ve film izlemek için ideal. Kutusunda şarj aleti ve kablosu var, iki yıl garantili.',
  ),
  used(
    'Tablet',
    'tablet-stand',
    'Tablet, 11 inç, standlı kılıfıyla',
    11800,
    'Altı ay kullanıldı. Kılıfı stand oluyor, kalemi de yanında. Ekranında koruyucu film takılı.',
  ),
  used(
    'Tablet',
    'tablet-kalem',
    'Çizim için tablet ve kalem',
    16400,
    'Dijital çizim için alındı, az kullanıldı. Kalemin iki yedek ucu var. Ekranı lekesiz.',
  ),
  used(
    'Tablet',
    'tablet-beyaz',
    'Beyaz tablet, 32 GB',
    3950,
    'Çocuklar için ideal, sağlam ve hafif. Pili hâlâ iyi, köşesinde küçük bir iz var.',
  ),
  fresh(
    'Kulaklık ve Ses',
    'kulaklik-siyah',
    'Kablosuz kulaklık, parlak siyah',
    1890,
    'Katlanabilir gövde, 30 saate varan pil. Kutusundan şarj kablosu ve taşıma kesesi çıkar.',
  ),
  used(
    'Kulaklık ve Ses',
    'kulaklik-deri',
    'Deri bantlı stüdyo kulaklığı',
    3400,
    'Metal gövde, gerçek deri bant. Sesi çok dengeli, evde plak dinlerken kullanıldı.',
  ),
  fresh(
    'Kulaklık ve Ses',
    'kulaklik-kirmizi',
    'Mikrofonlu kablolu kulaklık, kırmızı',
    490,
    'Hafif ve rahat, kablosunda ses düğmesi var. Uzaktan ders ve görüşme için birebir.',
  ),
  fresh(
    'Kulaklık ve Ses',
    'kulaklik-katlanir',
    'Katlanır kablosuz kulaklık, kırmızı siyah',
    1250,
    'Yumuşak yastıklı, spor yaparken kaymaz. 20 saat çalar, 2 saatte dolar.',
  ),
  fresh(
    'Akıllı Saat',
    'saat-mint',
    'Akıllı saat, mint silikon kayış',
    2150,
    'Nabız ve uyku takibi, suya dayanıklı gövde. Türkçe menü, bir hafta giden pil.',
  ),
  used(
    'Akıllı Saat',
    'saat-beyaz',
    'Yuvarlak akıllı saat, beyaz deri kayış',
    1700,
    'Şık ve ince. Kayışı yeni değişti, camı çiziksiz. Şarj aparatı yanında verilir.',
  ),
  used(
    'Akıllı Saat',
    'saat-gumus',
    'Akıllı saat, 45 mm, gümüş kasa',
    5600,
    'Kutusu ve ikinci kayışıyla birlikte. Pil sağlığı %95, kasasında iz yok.',
  ),
  fresh(
    'Akıllı Saat',
    'saat-spor',
    'Spor akıllı saat, GPS',
    3290,
    'Koşu, yüzme ve bisiklet modları var. Ekranı güneşte rahat okunur, 10 güne kadar pil.',
  ),

  // Ev ve Yaşam
  used(
    'Mobilya',
    'sallanan-koltuk',
    'Ahşap kollu dinlenme koltuğu',
    3850,
    'Kitap okumak için harika. Minderi yıkanabilir, ahşabında çizik yok. Demonte edilip gönderilir.',
  ),
  fresh(
    'Mobilya',
    'berjer-taba',
    'Deri berjer, taba',
    11900,
    'Dönen ayaklı, kolay silinen yüzey. Kurulu gelir, kutudan çıkarıp kullanabilirsiniz.',
    { brand: HOME },
  ),
  used('Mobilya', 'koltuk-buklet', 'Buklet koltuk ve puf', 8400, 'Krem rengi buklet kumaş. Sigara içilmeyen evden, puf da fiyata dahil.'),
  fresh(
    'Mobilya',
    'kanepe-gri',
    'Üç kişilik kanepe, gri keten',
    16500,
    'Sökülüp yıkanabilen kılıf, masif kayın ağacı ayak. Kapıdan rahat geçmesi için iki parça gelir.',
    { brand: HOME },
  ),
  used(
    'Beyaz Eşya',
    'camasir-makinesi',
    'Çamaşır makinesi, 8 kg',
    7200,
    'Üç yıllık, bakımı düzenli yapıldı. Sessiz çalışıyor, taşınma nedeniyle satılık.',
  ),
  used(
    'Beyaz Eşya',
    'camasir-kurutma',
    'Çamaşır ve kurutma makinesi takımı',
    19800,
    'İkisi birlikte satılıyor. Bir yıl kullanıldı, kullanım kılavuzları ve garanti belgeleri duruyor.',
  ),
  fresh(
    'Beyaz Eşya',
    'caydanlik',
    'Emaye çaydanlık, adaçayı yeşili',
    690,
    '1,5 litre. İndüksiyon dahil bütün ocaklara uygun, sapı ısınmaz.',
    { brand: HOME },
  ),
  fresh(
    'Beyaz Eşya',
    'moka-pot',
    'İkili moka pot takımı',
    540,
    'Üç ve altı fincanlık iki moka pot. Alüminyum gövde, yedek contasıyla gelir.',
    { brand: HOME },
  ),
  fresh(
    'Ev Dekorasyonu',
    'vazo-uclu',
    'Üçlü seramik vazo takımı',
    1450,
    'Elde şekillendirildi, her biri küçük farklar taşır. Kırılmaya karşı özel kutuda gönderilir.',
    { brand: HAND },
  ),
  fresh('Ev Dekorasyonu', 'vazo-krem', 'Krem seramik vazo', 420, 'Kuru çiçekler için ideal, içi sırlıdır. Yükseklik 22 cm.', {
    brand: HAND,
  }),
  fresh(
    'Ev Dekorasyonu',
    'vazo-gri',
    'Sırlı şişe vazo, gri',
    560,
    'Akıtma sır tekniğiyle yapıldı. Tek dal çiçekle çok güzel durur, 26 cm.',
    { brand: HAND },
  ),
  fresh('Ev Dekorasyonu', 'vazo-halka', 'Halka vazo, bej', 480, 'Mat yüzey, 24 cm. Konsol ve kitaplık için sade bir parça.', {
    brand: HOME,
  }),
  used(
    'Ev Dekorasyonu',
    'vazo-benekli',
    'Benekli küçük vazo',
    190,
    'Atölyeden alındı, çatlağı yok. 14 cm, çalışma masasına çok yakışıyor.',
    { brand: HAND },
  ),

  // Moda
  fresh(
    'Kadın Giyim',
    'kazak-triko',
    'Yumuşak triko kazak',
    890,
    'Yün karışımlı, kaşındırmaz. Fotoğraftaki kahve tonunun yanında krem rengi de var.',
    { brand: WEAR, ...size('M') },
  ),
  used(
    'Kadın Giyim',
    'yelek-yesil',
    'El örgüsü yün yelek, yeşil',
    650,
    'Anneannemin ördüğü, iki kez giyilmiş yelek. Saf yün, elde yıkanır.',
    { brand: HAND, ...size('S') },
  ),
  used(
    'Kadın Giyim',
    'bluz-keten',
    'Keten bluz, krem',
    540,
    'Yüzde yüz keten, beli lastikli. Bir yaz giyildi, lekesi ve sökülmesi yok.',
    size('S'),
  ),
  fresh('Kadın Giyim', 'bluz-lacivert', 'Kolsuz bluz, lacivert', 460, 'Ceket altına da tek başına da olur. Ütü istemez kumaş.', {
    brand: WEAR,
    ...size('M'),
  }),
  used(
    'Kadın Giyim',
    'kaban-tuvit',
    'Tüvit kaban, siyah beyaz',
    1900,
    'İki kış giyildi, kuru temizlemeden yeni çıktı. Astarı sağlam, cepleri derin.',
    size('L'),
  ),
  fresh(
    'Kadın Giyim',
    'trenckot',
    'Klasik trençkot, bej',
    2350,
    'Su itici kumaş, çıkarılabilir kemer. Kalıbı rahattır, kendi bedeninizi alın.',
    { brand: WEAR, ...size('M') },
  ),
  fresh('Erkek Giyim', 'gomlek-mavi', 'Oxford gömlek, açık mavi', 720, '%100 pamuk, düz kesim. İşte ve günlük hayatta rahatça giyilir.', {
    brand: WEAR,
    ...size('L'),
  }),
  fresh(
    'Erkek Giyim',
    'gomlek-uclu',
    'Üçlü gömlek seti: beyaz, mavi, pembe',
    1790,
    'Üç gömlek bir arada, tek tek almaktan daha uygun. Kolay ütülenir.',
    { brand: WEAR, ...size('M') },
  ),
  used(
    'Erkek Giyim',
    'ceket-deri',
    'Hakiki deri ceket, taba',
    3600,
    'Yıllar geçtikçe güzelleşen bir deri. Fermuarları yenilendi, astarı sağlam.',
    size('L'),
  ),
  used(
    'Erkek Giyim',
    'ceket-haki',
    'Haki ceket ve kot takım',
    1350,
    'Ceket ve kot pantolon birlikte satılıyor. Ayakkabı fiyata dahil değil.',
    size('M'),
  ),
  used('Erkek Giyim', 'ceket-kot', 'Yünlü yaka kot ceket', 980, 'Kışlık, içi sıcak tutuyor. Düğmeleri tam, rengi solmamış.', size('L')),
  used(
    'Ayakkabı',
    'bot-taba',
    'Deri bağcıklı bot, taba',
    1650,
    'Kösele taban, el dikişi. Kalıbıyla saklandı, boyası yeni yapıldı.',
    shoe(42),
  ),
  fresh(
    'Ayakkabı',
    'bot-kahve',
    'Su geçirmez outdoor bot',
    2290,
    'Kalın taban, yürüyüşte ayağı yormaz. Yarım numara büyük almanız önerilir.',
    { brand: SPORT, ...shoe(43) },
  ),
  fresh('Ayakkabı', 'cizme-siyah', 'Topuklu deri çizme, siyah', 2750, 'Yumuşak deri, 6 cm topuk. Kutusunda toz torbasıyla gelir.', {
    brand: WEAR,
    ...shoe(38),
  }),
  used('Ayakkabı', 'bez-lila', 'Bez ayakkabı, lila', 620, 'Birkaç kez giyildi, yıkanıp temizlendi. Bağcıkları yeni.', shoe(37)),
  fresh('Ayakkabı', 'spor-beyaz', 'Günlük spor ayakkabı, beyaz', 1290, 'Hafif taban, nefes alan yüzey. Her kıyafete uyar.', {
    brand: WEAR,
    ...shoe(41),
  }),
  fresh(
    'Çanta ve Aksesuar',
    'canta-gri',
    'Tokalı kol çantası, gri',
    1150,
    'Omuz askısı çıkarılabilir, içinde fermuarlı cep var. Tablet rahatça sığar.',
    { brand: WEAR },
  ),
  fresh(
    'Çanta ve Aksesuar',
    'canta-deri',
    'Hakiki deri omuz çantası',
    1980,
    'Tek parça deriden elde dikildi. Kullandıkça rengi koyulaşır.',
    { brand: HAND },
  ),
  fresh('Çanta ve Aksesuar', 'sirt-siyah', 'Mini sırt çantası, siyah', 870, 'Su itici yüzey, gizli arka cep. Günlük kullanım için hafif.', {
    brand: WEAR,
  }),
  used(
    'Çanta ve Aksesuar',
    'canta-vintage',
    'Vintage deri el çantası',
    1400,
    'Seksenlerden kalma, tokası çalışıyor. Derisi yeni bakım gördü.',
  ),
  fresh(
    'Çanta ve Aksesuar',
    'gozluk-yuvarlak',
    'Yuvarlak güneş gözlüğü',
    590,
    'UV400 koruma, kaplumbağa desenli çerçeve. Kılıfı ve bezi kutudan çıkar.',
    { brand: WEAR },
  ),
  fresh('Çanta ve Aksesuar', 'gozluk-altin', 'Pilot güneş gözlüğü, altın çerçeve', 640, 'Hafif metal çerçeve, degrade cam. UV400 koruma.', {
    brand: WEAR,
  }),
  used(
    'Çanta ve Aksesuar',
    'gozluk-metal',
    'İnce metal çerçeveli güneş gözlüğü',
    350,
    'Camlarında çizik yok, vidaları yeni sıkıldı. Kılıfıyla verilir.',
  ),

  // Spor ve Outdoor
  used(
    'Bisiklet',
    'bisiklet-turuncu',
    'Tek vites şehir bisikleti, bakır rengi',
    8900,
    'Zinciri ve lastikleri yeni değişti. 170–182 cm boy için uygun, 10 kilo.',
  ),
  used(
    'Bisiklet',
    'bisiklet-sepetli',
    'Sepetli klasik bisiklet',
    5400,
    'Selesi yumuşak, sepeti sağlam. Işıkları çalışıyor, kilidi hediye.',
  ),
  fresh(
    'Bisiklet',
    'bisiklet-renkli',
    'Tek vites bisiklet, mor ve turuncu',
    11200,
    'Kurulumu yapılmış olarak kutulanır; gidon ve pedalı takıp binebilirsiniz.',
    { brand: SPORT },
  ),
  fresh(
    'Spor Ekipmanı',
    'dambil-mat',
    'Dambıl çifti ve egzersiz matı',
    1240,
    '2 x 5 kg altıgen dambıl ve 8 mm kaymaz mat. Evde spora başlamak için yeterli.',
    { brand: SPORT },
  ),
  fresh('Spor Ekipmanı', 'kettlebell', 'Döküm kettlebell, 12 kg', 780, 'Tek parça döküm, kaymaz sap. Zemini çizmemesi için altı düzdür.', {
    brand: SPORT,
  }),
  used(
    'Spor Ekipmanı',
    'tenis-raketi',
    'Tenis raketi, telleri yeni',
    1650,
    'Orta seviye için hafif raket. Kordajı geçen ay değişti, kılıfı var.',
  ),
  fresh(
    'Spor Ekipmanı',
    'badminton',
    'Badminton seti, iki raket ve üç top',
    390,
    'Piknik ve bahçe için. Taşıma çantasıyla gelir, matara dahil değildir.',
    { brand: SPORT },
  ),
  used('Kamp', 'cadir-yesil', 'Dört kişilik kamp çadırı', 2900, 'İki sezon kullanıldı, yırtığı yok. Kazıkları tam, kurulumu 10 dakika.'),
  fresh('Kamp', 'cadir-gece', 'İki kişilik hafif çadır', 2450, '2,1 kilo, çift katmanlı. 3000 mm su geçirmezlik, sırt çantasına sığar.', {
    brand: SPORT,
  }),
  used(
    'Kamp',
    'sirt-kamp',
    'Kanvas kamp sırt çantası, 45 litre',
    1150,
    'Kalın kanvas ve deri tokalar. Yağmurluğu cebinde, fermuarları sağlam.',
  ),
  used('Kamp', 'fener', 'Gemici feneri, kırmızı', 480, 'Gaz yağıyla çalışır, camı sağlam. Kampta da balkonda da çok hoş duruyor.'),

  // Diğer
  used('Kitap', 'kitap-eski', 'Eski baskı roman seti, 9 kitap', 720, 'Bez ciltli, sayfaları tam. Kitaplık için de çok güzel duruyor.'),
  used(
    'Kitap',
    'kitap-desenli',
    'Desenli ciltli klasikler, 5 kitap',
    950,
    'Kapakları altın yaldızlı, eski baskı. Sırtlarında hafif yıpranma var.',
  ),
  used('Kitap', 'kitap-kirmizi', 'Kırmızı ciltli ansiklopedi takımı', 1100, 'Altı cilt, eksiği yok. Rafta durdu, sayfaları tertemiz.'),
  used('Kitap', 'kitap-dikey', 'Yabancı dilde klasik romanlar', 480, 'Beş kitap, okunmuş ama temiz. Altı çizili sayfa yok.'),
  used('Kitap', 'kitap-antika', 'Deri ciltli antika kitaplar', 2600, 'Koleksiyon için. Ciltleri onarım gördü, nemsiz ortamda saklandı.'),
  fresh('Bebek ve Çocuk', 'oyuncak-halka', 'Ahşap halka dizme oyunu', 320, 'Su bazlı boya, yuvarlatılmış kenarlar. 1 yaş ve üzeri için.', {
    brand: HAND,
  }),
  fresh(
    'Bebek ve Çocuk',
    'oyuncak-gokkusagi',
    'Ahşap gökkuşağı, 7 parça',
    380,
    'Dizilir, köprü olur, hayal gücünü besler. Masif ıhlamur ağacı.',
    { brand: HAND },
  ),
  fresh(
    'Bebek ve Çocuk',
    'oyuncak-blok',
    'Şekil ve renk eşleştirme blokları',
    290,
    'Beş şekil, sayıları öğretir. Kutusunda oyun kartları var.',
    { brand: HAND },
  ),
  used(
    'Bebek ve Çocuk',
    'oyuncak-araba',
    'Ahşap oyuncak araba',
    160,
    'Az oynandı, tekerlekleri rahat dönüyor. Tavşan fotoğraf içindir, fiyata dahil değildir.',
    { brand: HAND },
  ),
  used('Bebek ve Çocuk', 'ayicik-sepet', 'Peluş ayıcık ve hasır sepet', 260, 'Ayıcık yıkandı, sepeti oyuncak saklamak için ideal.'),
  fresh(
    'Bebek ve Çocuk',
    'ayicik-atki',
    'Atkılı peluş ayıcık, 35 cm',
    430,
    'Yumuşacık, yıkanabilir. Atkısı çıkarılabilir, hediye paketi yapılır.',
    { brand: HAND },
  ),
];
