/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Studio, Media, Collection, Director } from "./types";
import { RANKED_DIRECTOR_ARCHIVE } from "./directorsAllTime.generated";

export const STUDIOS: Studio[] = [
  {
    id: "warner_bros",
    name: "Warner Bros. Pictures",
    accentColor: "#0d47a1",
    description: "Sinema tarihine yön veren yüzyıllık efsanevi film stüdyosu."
  },
  {
    id: "marvel_studios",
    name: "Marvel Studios",
    accentColor: "#e50914",
    description: "Süper kahramanların evrensel sinematik serüvenleri."
  },
  {
    id: "universal",
    name: "Universal Pictures",
    accentColor: "#1565c0",
    description: "Dünyanın en köklü ve devasa sinematik hikaye anlatıcılarından biri."
  },
  {
    id: "paramount",
    name: "Paramount Pictures",
    accentColor: "#0288d1",
    description: "Zirvedeki yıldızların ve unutulmaz Hollywood destanlarının adresi."
  },
  {
    id: "disney",
    name: "Walt Disney Pictures",
    accentColor: "#00b0ff",
    description: "Hayalleri gerçeğe dönüştüren nesiller boyu büyülü yapımlar."
  },
  {
    id: "a24",
    name: "A24",
    accentColor: "#e4e4e7",
    description: "Bağımsız sinemanın avangart, sanatsal ve ödüllü başyapıtları."
  },
  {
    id: "sony",
    name: "Sony Pictures",
    accentColor: "#37474f",
    description: "Teknoloji ve yaratıcılığın birleştiği nefes kesen görsel maceralar."
  },
  {
    id: "lionsgate",
    name: "Lionsgate Films",
    accentColor: "#e11d48",
    description: "Sınırları zorlayan aksiyon ve modern gençlik efsaneleri."
  },
  {
    id: "dreamworks",
    name: "DreamWorks Animation",
    accentColor: "#29b6f6",
    description: "Her yaştan izleyiciyi güldüren ve duygulandıran animasyon dünyaları."
  },
  {
    id: "pixar",
    name: "Pixar Animation Studios",
    accentColor: "#e0e0e0",
    description: "Duyguların, dostluğun ve yaratıcı zekanın dijital mucizeleri."
  },
  {
    id: "hbo",
    name: "HBO",
    accentColor: "#5e35b1",
    description: "Televizyon tarihini değiştiren kült, ödüllü prestij yapımlar."
  },
  {
    id: "netflix",
    name: "Netflix",
    accentColor: "#e50914",
    description: "Dünyayı kasıp kavuran orijinal içerikler ve global fenomenler."
  },
  {
    id: "amazon_mgm",
    name: "Amazon MGM Studios",
    accentColor: "#ff9100",
    description: "Köklü stüdyo mirası ile modern dijital yayıncılığın buluşması."
  },
  {
    id: "legendary",
    name: "Legendary Entertainment",
    accentColor: "#bf360c",
    description: "Devasa canavarlar, epik dünyalar ve akıl almaz savaş sahneleri."
  },
  {
    id: "dc_studios",
    name: "DC Studios",
    accentColor: "#01579b",
    description: "Adaletin ve karanlık gecelerin ikonik kahramanlık hikayeleri."
  },
  {
    id: "columbia",
    name: "Columbia Pictures",
    accentColor: "#ffd600",
    description: "Meşaleli kadının sunduğu zamansız klasikler ve gişe canavarları."
  }
];

export const MOVIES_AND_SHOWS: Media[] = [
  {
    id: "dune-part-two",
    title: "Dune: Çöl Gezegeni Bölüm İki",
    originalTitle: "Dune: Part Two",
    type: "movie",
    year: 2024,
    genres: ["Bilim Kurgu", "Macera", "Dram"],
    rating: 8.9,
    runtime: "2s 46dk",
    overview: "Paul Atreides, ailesini yok eden komploculara karşı savaşırken Chani ve Fremenlerle birleşir. Hayatının aşkı ile bilinen evrenin kaderi arasında bir seçim yapmak zorunda kalan Paul, yalnızca kendisinin öngörebileceği korkunç bir geleceği engellemeye çalışır.",
    backdropUrl: "https://images.unsplash.com/photo-1509316975850-ff9c5deb0cd9?auto=format&fit=crop&q=80&w=1600",
    posterUrl: "https://images.unsplash.com/photo-1547234935-80c7145ec969?auto=format&fit=crop&q=80&w=600",
    studio: "legendary",
    director: "Denis Villeneuve",
    cast: ["Timothée Chalamet", "Zendaya", "Rebecca Ferguson", "Austin Butler", "Florence Pugh"],
    collectionId: "bilim_kurgu_destanlari",
    backdropGradient: "from-amber-950/90 via-slate-950/95 to-zinc-950/100",
    isSaliExclusive: true,
    isPopular: true,
    isFeatured: true,
    popularityScore: 98,
    awards: "6 Oscar Adaylığı & Görsel Efekt Ödülleri"
  },
  {
    id: "oppenheimer",
    title: "Oppenheimer",
    originalTitle: "Oppenheimer",
    type: "movie",
    year: 2023,
    genres: ["Biyografi", "Dram", "Tarih"],
    rating: 8.7,
    runtime: "3s 00dk",
    overview: "Fizikçi J. Robert Oppenheimer'ın, dünyayı kurtarmak için onu yok etme riskini göze almak zorunda kaldığı Manhattan Projesi'nde atom bombasının geliştirilme sürecindeki rolünü ve sonrasında yaşadığı vicdani hesaplaşmaları konu alıyor.",
    backdropUrl: "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&q=80&w=1600",
    posterUrl: "https://images.unsplash.com/photo-1447069387593-a5de0862481e?auto=format&fit=crop&q=80&w=600",
    studio: "universal",
    director: "Christopher Nolan",
    cast: ["Cillian Murphy", "Emily Blunt", "Matt Damon", "Robert Downey Jr.", "Florence Pugh"],
    collectionId: "christopher_nolan_koleksiyonu",
    backdropGradient: "from-stone-950/95 via-neutral-950/95 to-slate-950/100",
    isSaliExclusive: false,
    isPopular: true,
    popularityScore: 95,
    awards: "7 Oscar Ödülü (En İyi Film Dahil)"
  },
  {
    id: "the-batman",
    title: "The Batman",
    originalTitle: "The Batman",
    type: "movie",
    year: 2022,
    genres: ["Suç", "Dram", "Gizem", "Gerilim"],
    rating: 7.8,
    runtime: "2s 56dk",
    overview: "Gotham Şehri'ndeki yozlaşmayı araştıran ve sadist katil Riddler'ın peşine düşen Batman, çocukluğuna uzanan gizemleri deşifre etmek zorunda kalır. Dedektiflik yönü ön planda olan, karanlık, yağmurlu ve neo-noir bir şaheser.",
    backdropUrl: "https://images.unsplash.com/photo-1509248961158-e54f6934749c?auto=format&fit=crop&q=80&w=1600",
    posterUrl: "https://images.unsplash.com/photo-1534447677768-be436bb09401?auto=format&fit=crop&q=80&w=600",
    studio: "warner_bros",
    director: "Matt Reeves",
    cast: ["Robert Pattinson", "Zoë Kravitz", "Paul Dano", "Jeffrey Wright", "Colin Farrell"],
    collectionId: "christopher_nolan_koleksiyonu",
    backdropGradient: "from-red-950/30 via-neutral-950/95 to-stone-950/100",
    isSaliExclusive: false,
    isPopular: true,
    popularityScore: 89,
    awards: "3 Oscar Adaylığı"
  },
  {
    id: "interstellar",
    title: "Yıldızlararası",
    originalTitle: "Interstellar",
    type: "movie",
    year: 2014,
    genres: ["Bilim Kurgu", "Macera", "Dram"],
    rating: 8.7,
    runtime: "2s 49dk",
    overview: "İnsanlığın geleceği tehlikeye girdiğinde, bir grup astronot, insan neslinin devamını sağlayacak yaşanabilir yeni bir gezegen bulmak için solucan deliğinden geçerek bilinmeyen derinliklere doğru tehlikeli bir yolculuğa çıkar.",
    backdropUrl: "https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&q=80&w=1600",
    posterUrl: "https://images.unsplash.com/photo-1506318137071-a8e063b4bec0?auto=format&fit=crop&q=80&w=600",
    studio: "paramount",
    director: "Christopher Nolan",
    cast: ["Matthew McConaughey", "Anne Hathaway", "Jessica Chastain", "Michael Caine", "Matt Damon"],
    collectionId: "christopher_nolan_koleksiyonu",
    backdropGradient: "from-indigo-950/40 via-zinc-950/95 to-neutral-950/100",
    isSaliExclusive: false,
    isPopular: false,
    popularityScore: 97,
    awards: "1 Oscar Ödülü (En İyi Görsel Efekt)"
  },
  {
    id: "spider-verse",
    title: "Spider-Man: Örümcek Evreninde",
    originalTitle: "Spider-Man: Into the Spider-Verse",
    type: "movie",
    year: 2018,
    genres: ["Animasyon", "Aksiyon", "Macera"],
    rating: 8.4,
    runtime: "1s 57dk",
    overview: "Brooklynli genç Miles Morales, radyoaktif bir örümcek tarafından ısırıldıktan sonra süper güçler kazanır. Çoklu evrenin kapıları açıldığında, diğer boyutlardan gelen alternatif Örümcek Kahramanlar ile güçlerini birleştirip dünyayı kurtarmalıdır.",
    backdropUrl: "https://images.unsplash.com/photo-1511556532299-8f662fc26c06?auto=format&fit=crop&q=80&w=1600",
    posterUrl: "https://images.unsplash.com/photo-1635805737707-575885ab0820?auto=format&fit=crop&q=80&w=600",
    studio: "sony",
    director: "Peter Ramsey",
    cast: ["Shameik Moore", "Jake Johnson", "Hailee Steinfeld", "Mahershala Ali", "Nicolas Cage"],
    backdropGradient: "from-fuchsia-950/30 via-slate-950/95 to-black",
    isSaliExclusive: false,
    isPopular: true,
    popularityScore: 92,
    awards: "En İyi Animasyon Oscar Ödülü"
  },
  {
    id: "stranger-things",
    title: "Stranger Things",
    originalTitle: "Stranger Things",
    type: "show",
    year: 2016,
    genres: ["Bilim Kurgu", "Gizem", "Dram"],
    rating: 8.7,
    runtime: "4 Sezon",
    overview: "1980'lerin küçük bir Indiana kasabasında, genç bir çocuğun kaybolmasıyla başlayan sırlar zinciri; gizli hükümet deneyleri, doğaüstü karanlık güçler ve aniden ortaya çıkan telekinetik güçlere sahip gizemli bir kızın dahil olmasıyla iyice karmaşık bir hal alır.",
    backdropUrl: "https://images.unsplash.com/photo-1508700115892-45ecd05ae2ad?auto=format&fit=crop&q=80&w=1600",
    posterUrl: "https://images.unsplash.com/photo-1626814026160-2237a95fc5a0?auto=format&fit=crop&q=80&w=600",
    studio: "netflix",
    cast: ["Millie Bobby Brown", "Winona Ryder", "David Harbour", "Finn Wolfhard", "Gaten Matarazzo"],
    collectionId: "prestij_tv_dizileri",
    backdropGradient: "from-red-950/40 via-stone-950/95 to-neutral-950/100",
    isSaliExclusive: true,
    isPopular: true,
    popularityScore: 96,
    awards: "12 Primetime Emmy Ödülü",
    seasons: [
      { number: 1, episodeCount: 8, overview: "Will adında bir çocuk kaybolur ve kasabada gizemli bir arayış başlar." },
      { number: 2, episodeCount: 9, overview: "Will kurtulmuştur ancak canavarın gölgesi hala zihnindedir." },
      { number: 3, episodeCount: 8, overview: "Yaz sıcağında Starcourt AVM açılır, yeni tehlikeler uyanır." },
      { number: 4, episodeCount: 9, overview: "Vecna, Hawkins gençlerinin zayıf noktalarını kullanarak dehşet saçar." }
    ]
  },
  {
    id: "succession",
    title: "Succession",
    originalTitle: "Succession",
    type: "show",
    year: 2018,
    genres: ["Dram"],
    rating: 8.9,
    runtime: "4 Sezon",
    overview: "Dünyanın en büyük medya ve eğlence imparatorluklarından birini yöneten acımasız ve otoriter baba Logan Roy'un sağlığının bozulmasıyla, hırslı çocukları arasında şirketin kontrolünü ele geçirmek için başlayan entrika dolu, lüks ve vahşi taht savaşları.",
    backdropUrl: "https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&q=80&w=1600",
    posterUrl: "https://images.unsplash.com/photo-1507679799987-c73779587ccf?auto=format&fit=crop&q=80&w=600",
    studio: "hbo",
    cast: ["Brian Cox", "Jeremy Strong", "Sarah Snook", "Kieran Culkin", "Matthew Macfadyen"],
    collectionId: "prestij_tv_dizileri",
    backdropGradient: "from-amber-950/20 via-neutral-950/95 to-zinc-950/100",
    isSaliExclusive: true,
    isPopular: true,
    popularityScore: 94,
    awards: "19 Primetime Emmy Ödülü (En İyi Dram Dahil)",
    seasons: [
      { number: 1, episodeCount: 10, overview: "Logan Roy'un inmesiyle kardeşlerin ilk isyan dalgası başlar." },
      { number: 2, episodeCount: 10, overview: "Kendall, babasının gölgesinde sadık bir asker gibi ezilir." },
      { number: 3, episodeCount: 9, overview: "Aile içinde tam ölçekli bir savaş ilan edilir." },
      { number: 4, episodeCount: 10, overview: "İmparatorluğun kaderini belirleyecek nihai devir teslim." }
    ]
  },
  {
    id: "everything-everywhere",
    title: "Her Şey Her Yerde Aynı Anda",
    originalTitle: "Everything Everywhere All at Once",
    type: "movie",
    year: 2022,
    genres: ["Aksiyon", "Komedi", "Macera", "Bilim Kurgu"],
    rating: 7.8,
    runtime: "2s 19dk",
    overview: "Vergi dairesinde sıradan bir gün geçiren göçmen bir çamaşırhane sahibi kadın, aniden çoklu evrenlerin varlığını keşfeder. Diğer boyutlardaki benliklerinin yeteneklerine erişerek dünyayı yok olmaktan kurtarmak için çılgın bir maceraya atılır.",
    backdropUrl: "https://images.unsplash.com/photo-1500485035595-cbe6f645feb1?auto=format&fit=crop&q=80&w=1600",
    posterUrl: "https://images.unsplash.com/photo-1536440136628-849c177e76a1?auto=format&fit=crop&q=80&w=600",
    studio: "a24",
    director: "Daniel Kwan, Daniel Scheinert",
    cast: ["Michelle Yeoh", "Ke Huy Quan", "Stephanie Hsu", "Jamie Lee Curtis", "James Hong"],
    backdropGradient: "from-violet-950/30 via-slate-950/95 to-stone-950",
    isSaliExclusive: false,
    isPopular: false,
    popularityScore: 88,
    awards: "7 Oscar Ödülü (En İyi Film Dahil)"
  },
  {
    id: "shrek",
    title: "Şrek",
    originalTitle: "Shrek",
    type: "movie",
    year: 2001,
    genres: ["Animasyon", "Komedi", "Aile", "Fantastik"],
    rating: 7.9,
    runtime: "1s 30dk",
    overview: "Yalnız ve huzurlu çamur bataklığının masal kahramanları tarafından istila edilmesi üzerine, yeşil dev Şrek, Lord Farquaad ile bataklığını geri almak için bir anlaşma yapar: Güzel Prenses Fiona'yı ejderhanın koruduğu kuleden kurtarmak.",
    backdropUrl: "https://images.unsplash.com/photo-1448375240586-882707db888b?auto=format&fit=crop&q=80&w=1600",
    posterUrl: "https://images.unsplash.com/photo-1502082553048-f009c37129b9?auto=format&fit=crop&q=80&w=600",
    studio: "dreamworks",
    director: "Andrew Adamson",
    cast: ["Mike Myers", "Eddie Murphy", "Cameron Diaz", "John Lithgow"],
    backdropGradient: "from-emerald-950/40 via-zinc-950/95 to-black",
    isSaliExclusive: false,
    isPopular: false,
    popularityScore: 85,
    awards: "İlk En İyi Animasyon Oscar Ödülü"
  },
  {
    id: "toy-story-4",
    title: "Oyuncak Hikayesi 4",
    originalTitle: "Toy Story 4",
    type: "movie",
    year: 2019,
    genres: ["Animasyon", "Macera", "Komedi", "Aile"],
    rating: 7.7,
    runtime: "1s 40dk",
    overview: "Woody, Buzz ve arkadaşları, Bonnie'nin sınıfta atık malzemelerden yaptığı Forky adındaki yeni oyuncağıyla bir yolculuğa çıkar. Woody, eski dostu Bo Peep ile karşılaştığında, bir oyuncağın hayattaki asıl amacının ne olabileceğini derinlemesine sorgular.",
    backdropUrl: "https://images.unsplash.com/photo-1496568818309-53d7c7753022?auto=format&fit=crop&q=80&w=1600",
    posterUrl: "https://images.unsplash.com/photo-1606500549045-f60707e468d0?auto=format&fit=crop&q=80&w=600",
    studio: "pixar",
    director: "Josh Cooley",
    cast: ["Tom Hanks", "Tim Allen", "Annie Potts", "Tony Hale", "Keanu Reeves"],
    backdropGradient: "from-cyan-950/30 via-slate-950/95 to-zinc-950",
    isSaliExclusive: false,
    isPopular: false,
    popularityScore: 82,
    awards: "En İyi Animasyon Oscar Ödülü"
  },
  {
    id: "avatar-way-of-water",
    title: "Avatar: Suyun Yolu",
    originalTitle: "Avatar: The Way of Water",
    type: "movie",
    year: 2022,
    genres: ["Bilim Kurgu", "Macera", "Aksiyon"],
    rating: 7.6,
    runtime: "3s 12dk",
    overview: "Jake Sully ve Neytiri, Pandora üzerinde kurdukları mutlu aileyi korumak için eski bir tehdidin geri dönmesiyle birlikte evlerini terk etmek zorunda kalırlar. Pandora'nın büyüleyici okyanus kabilelerine sığınarak sularda hayatta kalmayı öğrenirler.",
    backdropUrl: "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&q=80&w=1600",
    posterUrl: "https://images.unsplash.com/photo-1548783309-a034293f06b6?auto=format&fit=crop&q=80&w=600",
    studio: "disney",
    director: "James Cameron",
    cast: ["Sam Worthington", "Zoe Saldana", "Sigourney Weaver", "Kate Winslet", "Stephen Lang"],
    collectionId: "bilim_kurgu_destanlari",
    backdropGradient: "from-sky-950/60 via-slate-950/95 to-neutral-950/100",
    isSaliExclusive: false,
    isPopular: true,
    popularityScore: 91,
    awards: "En İyi Görsel Efekt Oscar Ödülü"
  },
  {
    id: "la-la-land",
    title: "Aşıklar Şehri",
    originalTitle: "La La Land",
    type: "movie",
    year: 2016,
    genres: ["Müzikal", "Romantik", "Dram"],
    rating: 8.0,
    runtime: "2s 08dk",
    overview: "Los Angeles'ta yolları kesişen hayalperest bir caz piyanisti olan Sebastian ile aktris adayı Mia, kariyer basamaklarını tırmanırken aşklarını ayakta tutmaya çalışırlar. Modern dünyada sanatsal tutkular ve aşk arasındaki ağır çatışma.",
    backdropUrl: "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?auto=format&fit=crop&q=80&w=1600",
    posterUrl: "https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&q=80&w=600",
    studio: "lionsgate",
    director: "Damien Chazelle",
    cast: ["Ryan Gosling", "Emma Stone", "John Legend", "J.K. Simmons"],
    backdropGradient: "from-indigo-950/45 via-zinc-950/95 to-slate-950/100",
    isSaliExclusive: false,
    isPopular: false,
    popularityScore: 89,
    awards: "6 Oscar Ödülü (En İyi Yönetmen Dahil)"
  },
  {
    id: "the-mandalorian",
    title: "The Mandalorian",
    originalTitle: "The Mandalorian",
    type: "show",
    year: 2019,
    genres: ["Aksiyon", "Macera", "Bilim Kurgu"],
    rating: 8.7,
    runtime: "3 Sezon",
    overview: "Galaktik İmparatorluk'un çöküşünün ardından ve İlk Düzen'in ortaya çıkmasından önce geçen hikayede, Yeni Cumhuriyet'in yetki alanının dışındaki galaksinin uzak köşelerinde yalnız bir Mandalorlu ödül avcısının gizemli bir çocuğu koruma görevi anlatılıyor.",
    backdropUrl: "https://images.unsplash.com/photo-1618336753974-aae8e04506aa?auto=format&fit=crop&q=80&w=1600",
    posterUrl: "https://images.unsplash.com/photo-1534224039826-c7a0dea0e66a?auto=format&fit=crop&q=80&w=600",
    studio: "disney",
    cast: ["Pedro Pascal", "Carl Weathers", "Giancarlo Esposito", "Gina Carano"],
    collectionId: "prestij_tv_dizileri",
    backdropGradient: "from-zinc-900/50 via-neutral-950/95 to-black",
    isSaliExclusive: true,
    isPopular: false,
    popularityScore: 88,
    awards: "14 Primetime Emmy Ödülü",
    seasons: [
      { number: 1, episodeCount: 8, overview: "Mandalorlu, değerli bir hedefi teslim etmekten vazgeçip kaçar." },
      { number: 2, episodeCount: 8, overview: "Çocuğu kendi türü olan Jedi'lara teslim etmek için galaksiyi dolaşır." },
      { number: 3, episodeCount: 8, overview: "Mandalor halkının yıkılan ana vatanlarını birleştirme mücadelesi." }
    ]
  },
  {
    id: "the-boys",
    title: "The Boys",
    originalTitle: "The Boys",
    type: "show",
    year: 2019,
    genres: ["Aksiyon", "Dram", "Bilim Kurgu"],
    rating: 8.7,
    runtime: "4 Sezon",
    overview: "Süper kahramanların yozlaştığı, güçlerini kötüye kullandığı ve dev bir şirket olan Vought tarafından pazarlandığı bir dünyada, kendilerine 'The Boys' adını veren bir grup sıradan insan, bu sahte tanrıları devirmek için yola çıkar.",
    backdropUrl: "https://images.unsplash.com/photo-1514565131-fce0801e5785?auto=format&fit=crop&q=80&w=1600",
    posterUrl: "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&q=80&w=600",
    studio: "amazon_mgm",
    cast: ["Karl Urban", "Jack Quaid", "Antony Starr", "Erin Moriarty", "Dominique McElligott"],
    collectionId: "prestij_tv_dizileri",
    backdropGradient: "from-red-950/20 via-neutral-950/95 to-stone-950/100",
    isSaliExclusive: false,
    isPopular: true,
    popularityScore: 93,
    awards: "Emmy Adaylıkları & Kritik Başarı",
    seasons: [
      { number: 1, episodeCount: 8, overview: "Hughie, kız arkadaşının ölümünün ardından Butcher ile tanışır." },
      { number: 2, episodeCount: 8, overview: "Homelander kontrolden çıkarken Stormfront ekibe katılır." },
      { number: 3, episodeCount: 8, overview: "Asker Çocuk efsanesi uyanır ve süper yetenekler veren V24 formülü kullanılır." },
      { number: 4, episodeCount: 8, overview: "Hükümetin en üst kademelerinde süper kahraman entrikaları başlar." }
    ]
  },
  {
    id: "avengers-endgame",
    title: "Avengers: Endgame",
    originalTitle: "Avengers: Endgame",
    type: "movie",
    year: 2019,
    genres: ["Aksiyon", "Macera", "Bilim Kurgu"],
    rating: 8.4,
    runtime: "3s 01dk",
    overview: "Thanos'un evrenin yarısını yok ettiği yıkıcı olayların ardından, geride kalan Avengers üyeleri, kaybettiklerini geri getirmek ve evrende dengeyi yeniden kurmak için kuantum boyutunu kullanarak zamana meydan okuyan nihai bir plan yaparlar.",
    backdropUrl: "https://images.unsplash.com/photo-1462331940025-496dfbfc7564?auto=format&fit=crop&q=80&w=1600",
    posterUrl: "https://images.unsplash.com/photo-1635805737707-575885ab0820?auto=format&fit=crop&q=80&w=600",
    studio: "marvel_studios",
    director: "Anthony Russo, Joe Russo",
    cast: ["Robert Downey Jr.", "Chris Evans", "Mark Ruffalo", "Chris Hemsworth", "Scarlett Johansson"],
    backdropGradient: "from-violet-950/40 via-neutral-950/95 to-slate-950/100",
    isSaliExclusive: false,
    isPopular: true,
    popularityScore: 96,
    awards: "Tüm Zamanların En Çok Gişe Yapan İkinci Filmi"
  },
  {
    id: "the-dark-knight",
    title: "Kara Şövalye",
    originalTitle: "The Dark Knight",
    type: "movie",
    year: 2008,
    genres: ["Aksiyon", "Suç", "Dram"],
    rating: 9.0,
    runtime: "2s 32dk",
    overview: "Batman, Teğmen Gordon ve Savcı Harvey Dent, Gotham sokaklarını temizlemeye devam eder. Ancak, şehri anarşi ve kaosun eşiğine sürükleyen ve Batman'i fiziksel olduğu kadar psikolojik sınırlarına da zorlayan Joker adındaki yeni bir psikopat suç dehası ortaya çıkar.",
    backdropUrl: "https://images.unsplash.com/photo-1509248961158-e54f6934749c?auto=format&fit=crop&q=80&w=1600",
    posterUrl: "https://images.unsplash.com/photo-1478760329108-5c3ed9d495a0?auto=format&fit=crop&q=80&w=600",
    studio: "warner_bros",
    director: "Christopher Nolan",
    cast: ["Christian Bale", "Heath Ledger", "Aaron Eckhart", "Maggie Gyllenhaal", "Gary Oldman"],
    collectionId: "christopher_nolan_koleksiyonu",
    backdropGradient: "from-blue-950/30 via-slate-950/95 to-zinc-950/100",
    isSaliExclusive: false,
    isPopular: true,
    popularityScore: 98,
    awards: "2 Oscar Ödülü (Heath Ledger Dahil)"
  }
];

export const COLLECTIONS: Collection[] = [
  {
    id: "christopher_nolan_koleksiyonu",
    title: "Christopher Nolan Başyapıtları",
    description: "Zaman, algı, gerçeklik ve hafızanın sınırlarını zorlayan vizyoner yönetmenin devasa yapımları tek bir çatı altında.",
    backdropUrl: "https://images.unsplash.com/photo-1461360370896-922624d12aa1?auto=format&fit=crop&q=80&w=1600",
    posterUrl: "https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?auto=format&fit=crop&q=80&w=600",
    mediaIds: ["oppenheimer", "the-batman", "interstellar", "the-dark-knight"]
  },
  {
    id: "bilim_kurgu_destanlari",
    title: "Sinematik Galaksi Destanları",
    description: "Uzak dünyalar, derin uzay yolculukları ve insanlığın kaderini çizen en büyük görsel ve felsefi şölenler.",
    backdropUrl: "https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&q=80&w=1600",
    posterUrl: "https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&q=80&w=600",
    mediaIds: ["dune-part-two", "interstellar", "avatar-way-of-water"]
  },
  {
    id: "prestij_tv_dizileri",
    title: "Prestij ve Altın Çağ Dizileri",
    description: "Derinlikli karakterler, devasa bütçeli yapımlar ve televizyon yayıncılığında standartları belirleyen kült diziler.",
    backdropUrl: "https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&q=80&w=1600",
    posterUrl: "https://images.unsplash.com/photo-1574375927938-d5a98e8edd86?auto=format&fit=crop&q=80&w=600",
    mediaIds: ["stranger-things", "succession", "the-mandalorian", "the-boys"]
  }
];

export const DIRECTORS: Director[] = [
  {
    id: "nolan",
    tmdbId: 525,
    name: "Christopher Nolan",
    imageUrl: "https://image.tmdb.org/t/p/w500/xuAIuYSmsUzKlUMBFGVZaWsY3DZ.jpg",
    description: "Zaman bükücü kurguların, zihinsel labirentlerin ve IMAX devasa pratik efektlerinin dahi vizyoneri.",
    awards: "2 Oscar Ödülü • 11 Adaylık",
    masterpieces: "Oppenheimer, Interstellar, The Dark Knight"
  },
  {
    id: "villeneuve",
    tmdbId: 137427,
    name: "Denis Villeneuve",
    imageUrl: "https://image.tmdb.org/t/p/w500/zdDx9Xs93UIrJFWYApYR28J8M6b.jpg",
    description: "Derin atmosferik derinlik, kusursuz simetrik kompozisyonlar ve epik modern bilim kurgu dünyalarının usta mimarı.",
    awards: "3 Akademi Adaylığı",
    masterpieces: "Dune, Blade Runner 2049, Arrival"
  },
  {
    id: "scorsese",
    tmdbId: 1032,
    name: "Martin Scorsese",
    imageUrl: "https://image.tmdb.org/t/p/w500/g3DjfKsgZQWZiw30I20hZVk1oMX.jpg",
    description: "Karakterlerin ahlaki hesaplaşmalarını, Amerikan yeraltı dünyasını ve insan ruhunun karanlığını işleyen yaşayan en büyük efsane.",
    awards: "1 Oscar Ödülü • 10 Adaylık",
    masterpieces: "Goodfellas, Taxi Driver, Shutter Island"
  },
  {
    id: "cameron",
    tmdbId: 2710,
    name: "James Cameron",
    imageUrl: "https://image.tmdb.org/t/p/w500/9NAZnTjBQ9WcXAQEzZpKy4vdQto.jpg",
    description: "Sınırları zorlayan sualtı teknolojileri, 3D sinema devrimleri ve gişe tarihini baştan yazan vizyoner deha.",
    awards: "3 Oscar Ödülü • En İyi Yönetmen",
    masterpieces: "Avatar, Titanic, Terminator 2"
  },
  {
    id: "miyazaki",
    tmdbId: 608,
    name: "Hayao Miyazaki",
    imageUrl: "https://image.tmdb.org/t/p/w500/ouhjt9KugzhWtdEyBPipihB3ic8.jpg",
    description: "Ruhların kaçışını, uçan kaleleri ve doğa sevgisini el emeğiyle dokuyan Studio Ghibli kurucusu, anime dünyasının bilgesi.",
    awards: "2 Oscar Ödülü • Altın Ayı",
    masterpieces: "Ruhların Kaçışı, Yürüyen Şato, Komşum Totoro"
  },
  {
    id: "kubrick",
    tmdbId: 240,
    name: "Stanley Kubrick",
    imageUrl: "https://image.tmdb.org/t/p/w500/exfQ6vXXq7rMS5YWb3B88PK39a1.jpg",
    description: "Türler arasında kusursuz kadraj, karanlık mizah ve teknik yeniliklerle sinema dilini yeniden kuran titiz usta.",
    awards: "1 OSCAR • 13 ADAYLIK",
    masterpieces: "2001: A Space Odyssey, The Shining, A Clockwork Orange"
  },
  {
    id: "hitchcock",
    tmdbId: 2636,
    name: "Alfred Hitchcock",
    imageUrl: "https://image.tmdb.org/t/p/w500/108fiNM6poRieMg7RIqLJRxdAwG.jpg",
    description: "Gerilim, bakış açısı ve kurgu ritmini eşsiz bir görsel anlatıya dönüştüren sinemanın gerilim ustası.",
    awards: "5 OSCAR ADAYLIĞI • AFI ONURU",
    masterpieces: "Vertigo, Psycho, Rear Window"
  },
  {
    id: "kurosawa",
    tmdbId: 5026,
    name: "Akira Kurosawa",
    imageUrl: "https://image.tmdb.org/t/p/w500/g2iwSho2vJxVz7cbD1FAKAmPD6A.jpg",
    description: "Samuray destanlarını insan doğasıyla birleştirip dünya sinemasının aksiyon ve anlatı dilini değiştiren öncü.",
    awards: "ONURSAL OSCAR • ALTIN ASLAN",
    masterpieces: "Seven Samurai, Rashomon, Ran"
  },
  {
    id: "coppola",
    tmdbId: 1776,
    name: "Francis Ford Coppola",
    imageUrl: "https://image.tmdb.org/t/p/w500/IwGgkmW6IoJ9vuNF0T9CU3FYUX.jpg",
    description: "Aile, iktidar ve savaşın karanlık yüzünü operatik bir sinema diliyle anlatan Yeni Hollywood efsanesi.",
    awards: "5 OSCAR • 2 ALTIN PALMİYE",
    masterpieces: "The Godfather, Apocalypse Now, The Conversation"
  },
  {
    id: "spielberg",
    tmdbId: 488,
    name: "Steven Spielberg",
    imageUrl: "https://image.tmdb.org/t/p/w500/tZxcg19YQ3e8fJ0pOs7hjlnmmr6.jpg",
    description: "Seyirlik sinemayı duygusal anlatı, kusursuz sahneleme ve evrensel hikâyelerle buluşturan büyük usta.",
    awards: "3 OSCAR • 22 ADAYLIK",
    masterpieces: "Schindler's List, Jaws, Jurassic Park"
  },
  {
    id: "bergman",
    tmdbId: 6648,
    name: "Ingmar Bergman",
    imageUrl: "https://image.tmdb.org/t/p/w500/nkmOaXNRoioViN9OQf2n9Iu6akA.jpg",
    description: "İnanç, ölüm, yalnızlık ve insan ilişkilerini yalın ama sarsıcı yakın planlarla araştıran büyük auteur.",
    awards: "3 OSCAR KAZANAN FİLM • CANNES",
    masterpieces: "Persona, The Seventh Seal, Wild Strawberries"
  },
  {
    id: "fellini",
    tmdbId: 4415,
    name: "Federico Fellini",
    imageUrl: "https://image.tmdb.org/t/p/w500/r0GTpMWUrxgPRbMmv38mNggOBvA.jpg",
    description: "Rüyalar, anılar ve gösteri dünyasını taşkın bir hayal gücüyle kaynaştıran İtalyan sinemasının büyücüsü.",
    awards: "5 OSCAR • 12 ADAYLIK",
    masterpieces: "8½, La Dolce Vita, Amarcord"
  },
  {
    id: "tarkovsky",
    tmdbId: 8452,
    name: "Andrei Tarkovsky",
    imageUrl: "https://image.tmdb.org/t/p/w500/mytn9s5kc6CqzKZtbuJ73oA6ujy.jpg",
    description: "Zamanı, belleği ve maneviyatı şiirsel uzun planlarla şekillendiren sinemanın en özgün düşünürlerinden biri.",
    awards: "CANNES BÜYÜK ÖDÜLÜ • ALTIN ASLAN",
    masterpieces: "Stalker, Solaris, Mirror"
  },
  {
    id: "welles",
    tmdbId: 40,
    name: "Orson Welles",
    imageUrl: "https://image.tmdb.org/t/p/w500/e9lGmqQq3EsHeUQgQLByo275hcc.jpg",
    description: "Derin odak, cesur açılar ve doğrusal olmayan anlatıyla modern sinema gramerinin sınırlarını genişleten dahi.",
    awards: "1 OSCAR • ONURSAL OSCAR",
    masterpieces: "Citizen Kane, Touch of Evil, The Magnificent Ambersons"
  },
  {
    id: "lynch",
    tmdbId: 5602,
    name: "David Lynch",
    imageUrl: "https://image.tmdb.org/t/p/w500/wwBzRDoIW6Ld64h6OkQ6ImCZKsR.jpg",
    description: "Amerikan rüyasının altındaki tekinsizliği, bilinçaltı mantığı ve unutulmaz ses tasarımlarıyla görünür kılan auteur.",
    awards: "ONURSAL OSCAR • ALTIN PALMİYE",
    masterpieces: "Mulholland Drive, Blue Velvet, The Elephant Man"
  },
  {
    id: "leone",
    tmdbId: 4385,
    name: "Sergio Leone",
    imageUrl: "https://image.tmdb.org/t/p/w500/2576qoW8l9Z1nKGM10ar60aIwUu.jpg",
    description: "Aşırı yakın planlar, ağır gerilim ve Morricone müzikleriyle western türünü destansı biçimde yeniden yaratan usta.",
    awards: "DAVID DI DONATELLO • ALTIN KÜRE ADAYI",
    masterpieces: "The Good, the Bad and the Ugly, Once Upon a Time in the West"
  },
  {
    id: "tarantino",
    tmdbId: 138,
    name: "Quentin Tarantino",
    imageUrl: "https://image.tmdb.org/t/p/w500/1gjcpAa99FAOWGnrUvHEXXsRs7o.jpg",
    description: "Diyalog, tür sineması, müzik ve parçalı zaman kurgusunu kendine özgü enerjik bir üslupla birleştiren auteur.",
    awards: "2 OSCAR • 8 ADAYLIK",
    masterpieces: "Pulp Fiction, Inglourious Basterds, Django Unchained"
  },
  {
    id: "ridley-scott",
    tmdbId: 578,
    name: "Ridley Scott",
    imageUrl: "https://image.tmdb.org/t/p/w500/97SO7H0UlS3racqjeW5JTy8c6GM.jpg",
    description: "Tarihsel destanlardan bilim kurguya uzanan görkemli dünyaları güçlü atmosfer ve kusursuz tasarımla kuran usta.",
    awards: "3 EN İYİ YÖNETMEN OSCAR ADAYLIĞI",
    masterpieces: "Alien, Blade Runner, Gladiator"
  },
  {
    id: "bong-joon-ho",
    tmdbId: 21684,
    name: "Bong Joon-ho",
    imageUrl: "https://image.tmdb.org/t/p/w500/stwnTvZAoD8gEJEDHpDQyLCyDy5.jpg",
    description: "Sınıf çatışmasını kara mizah, gerilim ve türler arası keskin geçişlerle anlatan çağdaş Kore sinemasının ustası.",
    awards: "PARASITE: 4 OSCAR • ALTIN PALMİYE",
    masterpieces: "Parasite, Memories of Murder, Snowpiercer"
  },
  {
    id: "peter-jackson",
    tmdbId: 108,
    name: "Peter Jackson",
    imageUrl: "https://image.tmdb.org/t/p/w500/bNc908d59Ba8VDNr4eCcm4G1cR.jpg",
    description: "Fantastik dünyaları büyük ölçekli pratik efektler, dijital yenilik ve güçlü duygusal anlatıyla hayata geçiren vizyoner.",
    awards: "3 OSCAR • 12 ADAYLIK",
    masterpieces: "The Lord of the Rings, King Kong, Heavenly Creatures"
  }
];

// The curated home shelf always stays first; the generated archive fills positions 21–300.
export const ALL_TIME_DIRECTORS: Director[] = [
  ...DIRECTORS,
  ...RANKED_DIRECTOR_ARCHIVE
].slice(0, 300);
