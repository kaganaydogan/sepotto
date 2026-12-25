/** Örnek sitenin metinleri (karar #111): değerlendirme, soru ve mesajlar. Telefon ve e-posta içermez (sitedeki kural). */
const REVIEWS_ANY = [
  'Fotoğraftakiyle birebir aynı, açıklamadaki her şey doğru.',
  'Çok iyi paketlenmişti, tek çizik olmadan geldi.',
  'İki günde geldi, satıcı sorularıma hemen cevap verdi.',
  'Paketleme özenliydi, hediye olarak aldım ve çok beğenildi.',
  'Bu fiyata bu kaliteyi beklemiyordum. Gayet memnunum.',
  'Annem için almıştım, bayıldı. Teşekkürler.',
  'Tam aradığım gibiydi. Gönül rahatlığıyla alabilirsiniz.',
  'Satıcı çok ilgiliydi, pakete küçük bir not bile eklemiş.',
  'Birkaç hafta kullandıktan sonra yazıyorum, hiçbir sorun yok.',
  'Malzemesi hissediliyor, ucuz durmuyor. Tavsiye ederim.',
  'Ertesi gün kargoya verildi. Yeniden alırım.',
];

/** Ürün türüne göre: 4–5 yıldızlı yorumlar ve soru-cevaplar (geneller ayrıca eklenir) */
const BY_CATEGORY: { match: RegExp; reviews: string[]; questions: [string, string][] }[] = [
  {
    match: /Giyim/,
    reviews: [
      'Kumaşı beklediğimden kaliteli çıktı, dikişleri düzgün. Bedeni tam oldu.',
      'Kalıbı çok rahat, bütün gün giydim. Bir tane daha almayı düşünüyorum.',
      'Bedende kararsızdım, satıcının önerisini dinledim ve tam oldu.',
      'Yıkadıktan sonra ne çekti ne soldu. Çok memnunum.',
    ],
    questions: [
      ['Kalıbı dar mı, bir beden büyük mü almalıyım?', 'Kalıbı normaldir, kendi bedeninizi alabilirsiniz.'],
      ['Makinede yıkanıyor mu?', 'Hassas programda 30 derecede yıkayabilirsiniz, kurutma makinesine atmayın.'],
    ],
  },
  {
    match: /Ayakkabı/,
    reviews: [
      'Numarası tam geldi, ilk günden ayağımı vurmadı.',
      'Tabanı rahat, uzun yürüyüşte bile yormadı.',
      'Rengi fotoğraftakinden de güzel, her şeyle giyiliyor.',
    ],
    questions: [
      ['Kalıbı dar mı, tam numara mı almalıyım?', 'Tam kalıptır, kendi numaranızı alabilirsiniz.'],
      ['Yağmurda giyilir mi?', 'Hafif yağmurda sorun olmaz, sonrasında kurulamanız yeterli.'],
    ],
  },
  {
    match: /Çanta/,
    reviews: [
      'Hem şık hem kullanışlı, her gün yanımda.',
      'Duruşu çok güzel, görenler nereden aldığımı soruyor.',
      'Hafif ve sağlam, fiyatının hakkını veriyor.',
    ],
    questions: [['Kutusu ya da kılıfı var mı?', 'Evet, kendi kutusunda ve koruyucu kılıfıyla gönderiyorum.']],
  },
  {
    match: /Telefon|Tablet|Kulaklık|Saat/,
    reviews: [
      'Pili söylendiği kadar gidiyor. Bir haftadır her gün kullanıyorum.',
      'Kurulumu iki dakika sürdü, sorunsuz çalışıyor.',
      'Bağlantısı hızlı, hiç kopma yaşamadım.',
      'Kardeşime aldım, çok sevdi. Garanti belgesi de kutudaydı.',
    ],
    questions: [
      ['Türkiye garantili mi?', 'Garanti durumu ilanda yazıyor, belgesiyle birlikte gönderiyorum.'],
      ['Şarj kablosu kutudan çıkıyor mu?', 'Evet, kablosu yanında geliyor.'],
    ],
  },
  {
    match: /Bilgisayar/,
    reviews: [
      'Evden çalışırken kullanıyorum, işimi fazlasıyla görüyor.',
      'Kutusu kapalı ve faturalı geldi, hemen kurup kullanmaya başladım.',
      'Görüntüsü çok net, gözüm hiç yorulmuyor.',
    ],
    questions: [
      ['Türkiye garantili mi?', 'Garanti durumu ilanda yazıyor, belgesiyle birlikte gönderiyorum.'],
      ['Bağlantı kabloları dahil mi?', 'Evet, kutusundaki bütün kablolar yanında geliyor.'],
    ],
  },
  {
    match: /Mobilya/,
    reviews: [
      'Salonun havasını değiştirdi. Rengi fotoğraftakiyle aynı.',
      'Çok rahat ve sağlam, kurulumu da kolaydı.',
      'Kargo ekibi eve kadar taşıdı, ayağında tek çizik yoktu.',
    ],
    questions: [
      ['Apartman kapısından geçer mi?', 'Standart kapılardan rahat geçiyor, bugüne kadar sorun yaşamadık.'],
      ['Kurulumu zor mu?', 'Hayır, tek kişi kısa sürede kurabilir.'],
    ],
  },
  {
    match: /Eşya/,
    reviews: [
      'Kullanımı kolay, temizliği daha da kolay.',
      'Mutfağa çok yakıştı, her sabah kullanıyorum.',
      'Beklediğimden daha ağır ve sağlam.',
    ],
    questions: [['Hasarlı gelirse ne oluyor?', 'Köpüklü kutuyla gönderiyoruz. Hasarlı gelirse iade alıyoruz.']],
  },
  {
    match: /Dekorasyon/,
    reviews: [
      'El işçiliği belli oluyor, her detayı düşünülmüş.',
      'Sade ve şık. Gelen misafirler nereden aldığımı soruyor.',
      'Konsolun üstüne koydum, odanın havası değişti.',
    ],
    questions: [
      ['Kırılmadan gelir mi?', 'Köpüklü çift kutuyla gönderiyoruz. Hasarlı gelirse yenisini yolluyoruz.'],
      ['İçine su konur mu?', 'Az miktarda suyla canlı çiçek için de kullanabilirsiniz.'],
    ],
  },
  {
    match: /Bebek/,
    reviews: ['Çocuğum elinden bırakmıyor.', 'Kenarları pürüzsüz, içim rahat.', 'Yeğenime aldım, günün en sevilen hediyesi oldu.'],
    questions: [['Kaç yaş için uygun?', 'Bir yaş ve üzeri için uygundur, küçük parçası yoktur.']],
  },
  {
    match: /Bisiklet|Spor|Kamp/,
    reviews: [
      'Hafta sonu denedik, çok memnun kaldık.',
      'Sağlam yapılmış, yıllarca gider.',
      'Yeni başlayanlar için de rahat, tavsiye ederim.',
    ],
    questions: [['Yeni başlayan biri için uygun mu?', 'Evet, kullanımı kolaydır. Takıldığınız yerde mesaj atabilirsiniz.']],
  },
  {
    match: /Kitap/,
    reviews: [],
    questions: [
      ['Eksik ya da yırtık sayfa var mı?', 'Yok, hepsini tek tek kontrol ettim.'],
      ['Tek kitap olarak satar mısınız?', 'Takımı bozmak istemiyorum, birlikte satıyorum.'],
    ],
  },
];
const kindOf = (category: string) => {
  const kind = BY_CATEGORY.find((k) => k.match.test(category));
  if (!kind) throw new Error(`"${category}" için örnek metin yok.`);
  return kind;
};
export const goodReviews = (category: string): string[] => [...kindOf(category).reviews, ...REVIEWS_ANY];
export const questionsFor = (category: string, condition: 'NEW' | 'USED'): [string, string][] => [
  ...kindOf(category).questions,
  ...QUESTIONS_ANY[condition],
];

/** 3 yıldız */
export const FAIR = [
  'Ürün fena değil ama kargo beklediğimden geç geldi.',
  'İş görüyor. Rengi fotoğraftakinden bir ton koyu.',
  'Fiyatına göre idare eder, paketleme daha özenli olabilirdi.',
  'Güzel ama biraz küçük geldi. Ölçülere dikkat edin.',
  'Beklentimi tam karşılamadı, yine de kullanıyorum.',
];

/** 1–2 yıldız */
export const POOR = [
  'Kutusu ezik geldi, ürünün köşesinde iz vardı. İletişim iyiydi ama hayal kırıklığı.',
  'Fotoğrafta daha kaliteli duruyordu. Bu fiyata beklentim yüksekti.',
  'Beklediğim gibi çıkmadı, iade süreciyle uğraştım.',
];

export const REPLIES_GOOD = [
  'Güzel yorumunuz için teşekkür ederiz, iyi günlerde kullanın.',
  'Beğenmenize çok sevindim, yine bekleriz.',
  'Teşekkürler! Bir sorunuz olursa mesajla yazabilirsiniz.',
];
export const REPLIES_POOR = [
  'Yaşadığınız sorun için üzgünüz. Sipariş üzerinden mesaj atarsanız hemen çözelim.',
  'Geri bildiriminiz için teşekkürler, paketlememizi güçlendirdik.',
];

/** Soru ve cevabı: her türlü sıfır ve ikinci el ürün */
const QUESTIONS_ANY: Record<'NEW' | 'USED', [string, string][]> = {
  NEW: [
    [
      'Bugün sipariş versem ne zaman kargoya verirsiniz?',
      'Öğlene kadar verilen siparişleri aynı gün, sonrakileri ertesi iş günü gönderiyoruz.',
    ],
    ['Fatura paketin içinden çıkıyor mu?', 'Evet, faturanız paketin içinde gelir.'],
    ['Hediye paketi yapıyor musunuz?', 'Yapıyoruz. Sipariş verdikten sonra mesajla yazmanız yeterli.'],
    ['Fotoğraftaki renk gerçekte de aynı mı?', 'Evet, gün ışığında çekildi. Ekran ayarına göre çok az fark olabilir.'],
    ['İki tane alsam aynı pakette gelir mi?', 'Evet, aynı siparişteki ürünleri tek pakette gönderiyoruz.'],
  ],
  USED: [
    ['Gözle görülür bir kusuru var mı?', 'Yok. Açıklamada yazandan başka bir iz bulunmuyor.'],
    ['Fiyatta pazarlık payı var mı?', 'Fiyatı uygun tuttum, kusura bakmayın.'],
    ['Ne zamandır kullanıyorsunuz?', 'Yaklaşık bir buçuk yıldır, özenli kullandım.'],
    ['Neden satıyorsunuz?', 'Yenisini aldım, kenarda durmasın istedim.'],
    ['Başka açıdan fotoğraf ekleyebilir misiniz?', 'İlana yakın plan fotoğraf ekledim, bakabilirsiniz.'],
  ],
};
/** Cevap bekleyen sorular */
export const OPEN_QUESTIONS = [
  'Farklı bir rengi stoklara gelecek mi?',
  'Hafta sonu kargoya veriyor musunuz?',
  'Adresim köyde, teslimatta sorun olur mu?',
  'İki adet alırsam kargo tek mi ödenir?',
];

/** Konuşmalar: 'A' alıcı, 'S' satıcı */
export const CHATS: ['A' | 'S', string][][] = [
  [
    ['A', 'Merhaba, ürün hâlâ satılık mı?'],
    ['S', 'Merhaba, evet satılık. Bugün sipariş verirseniz yarın kargoya veririm.'],
    ['A', 'Çok iyi. Kutusunda başka bir şey var mı?'],
    ['S', 'Kablosu ve kullanım kılavuzu da içinde.'],
    ['A', 'Harika, akşam sipariş veriyorum.'],
    ['S', 'Teşekkürler, iyi akşamlar.'],
  ],
  [
    ['A', 'Selam, bedeni konusunda kararsızım. 1,70 boy ve 62 kiloyum.'],
    ['S', 'Selam, M beden size tam olur. Kalıbı rahattır.'],
    ['A', 'Teşekkür ederim, olmazsa iade edebiliyorum değil mi?'],
    ['S', 'Tabii, 14 gün içinde iade edebilirsiniz.'],
  ],
  [
    ['A', 'Merhaba, siparişim bugün ulaştı. Çok güzel paketlemişsiniz, teşekkürler.'],
    ['S', 'Rica ederim, güle güle kullanın. Değerlendirme yazarsanız çok sevinirim.'],
  ],
  [
    ['A', 'Merhaba, elden teslim mümkün mü?'],
    ['S', 'Merhaba, yalnız site üzerinden ve kargoyla gönderiyorum. Böylesi ikimiz için de güvenli.'],
    ['A', 'Haklısınız. Kargo kaç günde gelir?'],
    ['S', 'Genelde iki iş günü sürüyor.'],
  ],
  [
    ['A', 'İyi günler, ürünün arkasından bir fotoğraf rica edebilir miyim?'],
    ['S', 'İlana yakın plan fotoğraf ekledim, orada görebilirsiniz.'],
    ['A', 'Gördüm, tertemizmiş. Biraz düşünüp döneceğim.'],
  ],
  [
    ['A', 'Merhaba, takip numarası sistemde görünmüyor.'],
    ['S', 'Merhaba, kargo akşam işliyor. Bu gece görünür olur.'],
    ['A', 'Tamam, bilgilendirme için teşekkürler.'],
    ['S', 'Rica ederim, bir sorun olursa buradayım.'],
  ],
];
export const BAD_CHAT: ['A' | 'S', string][] = [
  ['A', 'Merhaba, ürünle ilgileniyorum.'],
  ['S', 'Merhaba, siteden almayın, komisyon kesiyorlar. Parayı doğrudan hesabıma yollarsanız yarı fiyatına veririm.'],
  ['A', 'Bunu istemiyorum, site dışında ödeme yapmam.'],
  ['S', 'Son teklifim bu, yarın fiyat artacak.'],
];
