// Ortak taslak verisi: gercek afis/backdrop dosyalari film-series-concepts/assets altindan okunur.
const A = "../film-series-concepts/assets/";
const img = (folder, file) => encodeURI(A + folder + "/" + file);

const COLLECTIONS = [
  {
    title: "Yüzüklerin Efendisi", tag: "Epik Fantezi", file: "001-yüzüklerin-efendisi.jpg",
    years: "2001–2003", filmCount: 3, rating: 8.4, accent: "226,184,92",
    description: "Tolkien'in efsanevi romanından Peter Jackson imzasıyla beyaz perdeye taşınan, Orta Dünya'nın kaderini belirleyen üçleme.",
    films: [
      { title: "Yüzük Kardeşliği", year: 2001, rating: 8.4, file: "001-yüzüklerin-efendisi-01-lord-of-the-rings-the-fellowship-of-the-ring.jpg" },
      { title: "İki Kule", year: 2002, rating: 8.4, file: "001-yüzüklerin-efendisi-02-lord-of-the-rings-the-two-towers.jpg" },
      { title: "Kralın Dönüşü", year: 2003, rating: 8.5, file: "001-yüzüklerin-efendisi-03-lord-of-the-rings-the-return-of-the-king.jpg" }
    ]
  },
  {
    title: "Hobbit", tag: "Macera", file: "002-hobbit.jpg",
    years: "2012–2014", filmCount: 3, rating: 7.6, accent: "132,196,112",
    description: "Bilbo Baggins'in Yalnız Dağ'a uzanan beklenmedik yolculuğunu anlatan, Orta Dünya'ya dönüş üçlemesi.",
    films: [
      { title: "Beklenmedik Yolculuk", year: 2012, rating: 7.8, file: "002-hobbit-01-hobbit-an-unexpected-journey.jpg" },
      { title: "Smaug'un Çorak Toprakları", year: 2013, rating: 7.6, file: "002-hobbit-02-hobbit-the-desolation-of-smaug.jpg" },
      { title: "Beş Ordunun Savaşı", year: 2014, rating: 7.4, file: "002-hobbit-03-hobbit-the-battle-of-the-five-armies.jpg" }
    ]
  },
  {
    title: "Yıldız Savaşları", tag: "Uzay Operası", file: "003-yıldız-savaşları.jpg",
    years: "1977–2019", filmCount: 9, rating: 7.5, accent: "96,168,255",
    description: "George Lucas'ın yarattığı, galaksiler arası destansı mücadeleyi konu alan efsanevi bilim kurgu serisi.",
    films: [
      { title: "Yeni Bir Umut", year: 1977, rating: 8.6, file: "003-yıldız-savaşları-01-star-wars.jpg" },
      { title: "İmparator Geri Dönüyor", year: 1980, rating: 8.7, file: "003-yıldız-savaşları-02-empire-strikes-back.jpg" },
      { title: "Jedi'ın Dönüşü", year: 1983, rating: 8.3, file: "003-yıldız-savaşları-03-return-of-the-jedi.jpg" }
    ]
  },
  {
    title: "Harry Potter", tag: "Büyü", file: "004-harry-potter.jpg",
    years: "2001–2011", filmCount: 8, rating: 7.8, accent: "214,108,84",
    description: "J.K. Rowling'in romanlarından uyarlanan, genç büyücü Harry'nin Hogwarts'taki yolculuğunu anlatan seri.",
    films: [
      { title: "Felsefe Taşı", year: 2001, rating: 7.9, file: "004-harry-potter-01-harry-potter-and-the-philosopher-s-stone.jpg" },
      { title: "Sırlar Odası", year: 2002, rating: 7.5, file: "004-harry-potter-02-harry-potter-and-the-chamber-of-secrets.jpg" },
      { title: "Azkaban Tutsağı", year: 2004, rating: 7.9, file: "004-harry-potter-03-harry-potter-and-the-prisoner-of-azkaban.jpg" }
    ]
  },
  {
    title: "Kara Şövalye", tag: "Süper Kahraman", file: "005-kara-şövalye.jpg",
    years: "2005–2012", filmCount: 3, rating: 8.0, accent: "150,176,210",
    description: "Christopher Nolan'ın Gotham'ı ve Batman'i karanlık, gerçekçi bir dille yeniden kurduğu üçleme.",
    films: [
      { title: "Batman Begins", year: 2005, rating: 8.2, file: "005-kara-şövalye-01-batman-begins.jpg" },
      { title: "Kara Şövalye", year: 2008, rating: 9.0, file: "005-kara-şövalye-02-dark-knight.jpg" },
      { title: "Kara Şövalye Yükseliyor", year: 2012, rating: 8.4, file: "005-kara-şövalye-03-dark-knight-rises.jpg" }
    ]
  }
];

COLLECTIONS.forEach((c) => {
  c.poster = img("posters", c.file);
  c.backdrop = img("backdrops", c.file);
  c.films.forEach((f) => { f.poster = img("parts", f.file); });
});
