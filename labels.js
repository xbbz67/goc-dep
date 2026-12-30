// Tên tiếng Việt cho các loại mà mô hình phân loại ảnh (ImageNet, 1.000 loại) nhận ra.
// Chỉ giữ những thứ người ta hay chụp; loại không có ở đây thì app không gọi tên bừa.
// "a-b" là khoảng, "a+b" là nhiều số.

const TABLE = {
  animal: '151-268:chó,281-285:mèo,7-24+80-100+127-146:chim,0-6+389-397:cá,107:sứa,33-37:rùa,38-48:thằn lằn,52-68:rắn,'
    + '30-32:ếch,322-326:bướm,319+320:chuồn chuồn,308+309:ong,300-307:bọ cánh cứng,113:ốc sên,118-121:cua,'
    + '269-272:sói,277-280:cáo,286-289:mèo lớn,290:báo,291:sư tử,292:hổ,294-297:gấu,330-332:thỏ,333:chuột hamster,335:sóc,'
    + '338:chuột lang,339:ngựa,340:ngựa vằn,341-343:lợn,345-347:trâu bò,348-350:cừu,351-353:linh dương,354:lạc đà,365-382:khỉ,'
    + '385+386:voi,387:gấu trúc đỏ,388:gấu trúc,850:gấu bông',
  food: '504+968:tách cà phê,967:cà phê,550+505:cà phê,440+441:bia,966+572:ly vang,907:chai rượu,898+737:chai nước,849:ấm trà,'
    + '503:cocktail,809+925:tô súp,926:lẩu,927:bánh ngọt,928:kem,929:kem que,930:bánh mì,931:bánh vòng,932:bánh quy xoắn,'
    + '933:burger,934:hot dog,963:pizza,959:mì,965:bánh cuốn,962:món thịt,935:món khoai,924:món sốt,960:sô cô la,964:bánh nướng,'
    + '923:đĩa đồ ăn,937+938+936+944:rau,943+939:dưa chuột,945:ớt chuông,947:nấm,948:táo,949:dâu tây,950:cam,951:chanh,952:quả sung,'
    + '953:dứa,954:chuối,955:mít,956:mãng cầu,957:lựu,987+998:ngô',
  thing: '985:hoa cúc,986:hoa lan,883:bình hoa,738:chậu cây,991-997:nấm,'
    + '436+511+817+656+627+468+751+661+609:ô tô,717+867+864+569+555:xe tải,407:xe cứu thương,654+779+874:xe buýt,'
    + '670+665:xe máy,671+444:xe đạp,466+547+820+705+829:tàu,404+895:máy bay,417:khinh khí cầu,'
    + '472+576:thuyền nhỏ,484+780+871+914:thuyền buồm,510+628+814+554+625:tàu thuyền,'
    + '402+420+546:đàn ghi ta,889+486:đàn,579+881:đàn piano,541:trống,'
    + '759+732:máy ảnh,620+681:laptop,487+590:điện thoại,508+878:bàn phím,673:chuột máy tính,664+782+527+851:màn hình,'
    + '632:loa,754:đài,650:micro,605:máy nghe nhạc,'
    + '409+892:đồng hồ,531+826:đồng hồ,530:đồng hồ,604:đồng hồ cát,'
    + '711:nước hoa,629:son,551:phấn,631+838:kem dưỡng,836+837:kính mát,679:vòng cổ,770:giày,630+514:giày,774+502:dép,'
    + '414:ba lô,748+636:túi xách,893:ví,515+808:mũ,518:mũ bảo hiểm,879:ô,'
    + '470:nến,846+619:đèn bàn,818:đèn,607:đèn bí ngô,607+417:bóng,429+430+522+574+722+768+805+852+890:quả bóng,'
    + '703:ghế băng,765+559:ghế,831:sofa,843:xích đu,637:hộp thư,682+649:tượng đài,816:cuộn chỉ,611:tranh ghép,'
    + '917+921:sách,445+638+639:đồ bơi,578+614+689:váy,643:mặt nạ,872:chân máy,876+435:bồn tắm,725+899:bình nước,'
    + '701:dù lượn,672:lều,870:xe ba bánh,690+603+612:xe kéo,866:máy cày,'
    + '448:nhà chim,863:cột totem,877:cổng soát,744:tên lửa',
};
// Khung cảnh: tên và những loại chỉ có thể gặp trong cảnh đó.
const SCENES = [
  { id: 'sea', name: 'cảnh biển', of: '977+978+460+976+718' },
  { id: 'mountain', name: 'cảnh núi', of: '970+979+980+972' },
  { id: 'lake', name: 'cảnh hồ', of: '975+536+449+525' },
  { id: 'temple', name: 'chùa, tháp', of: '832+668' },
  { id: 'building', name: 'công trình', of: '483+663+497+698+538+873+500+442+437+649+682+888+839+821+900+727' },
  { id: 'field', name: 'cảnh đồng quê', of: '984+958+425+853+912+345+595+856' },
  { id: 'garden', name: 'sân vườn', of: '562+580+706+716+825' },
  { id: 'cafe', name: 'góc quán', of: '762+415+454+624+509+860+582' },
  { id: 'street', name: 'đường phố', of: '919+829+920+468+874+424' },
];
const list = text => text.split('+').flatMap(p => {
  const [a, b = a] = p.split('-').map(Number);
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
});

const NAME = new Map();
for (const [kind, text] of Object.entries(TABLE)) for (const item of text.split(',')) {
  const [ids, name] = item.split(':');
  for (const i of list(ids)) if (!NAME.has(i)) NAME.set(i, { kind, name });
}
const SCENE = new Map();
for (const s of SCENES) for (const i of list(s.of)) SCENE.set(i, s);

// guesses: [[số loại, điểm]…]. Gộp điểm các loại cùng tên (mọi giống chó đều là "chó").
export function nameOf(guesses) {
  const sum = new Map();
  for (const [i, p] of guesses) {
    const n = NAME.get(i);
    if (n) { const e = sum.get(n.name) || { ...n, score: 0 }; e.score += p; sum.set(n.name, e); }
  }
  return [...sum.values()].sort((a, b) => b.score - a.score);
}
// Từ bộ nhận khung cảnh tự train. scores: [[tên cảnh, xác suất]…]. 'home' là phòng ở nhà: học riêng để không gọi nhầm là quán, thấy thì im lặng.
export function sceneFrom(scores) {
  const [id, score] = scores.reduce((a, b) => b[1] > a[1] ? b : a);
  if (id === 'none' || id === 'home' || score < (id === 'cafe' ? .5 : .4)) return null;
  const p = Object.fromEntries(scores), mixed = (id === 'sea' || id === 'lake') && Math.min(p.sea, p.lake) > .25 * score;
  return { id, name: mixed ? 'cảnh sông nước' : SCENES.find(s => s.id === id).name, score, total: 1 };
}
// Dự phòng khi không tải được bộ trên: gộp theo danh sách loại soạn tay.
export function sceneOf(guesses) {
  const sum = new Map(); let total = 0;
  for (const [i, p] of guesses) {
    const s = SCENE.get(i);
    if (s) { total += p; sum.set(s, (sum.get(s) || 0) + p); }
  }
  const best = [...sum].sort((a, b) => b[1] - a[1])[0];
  if (!best) return null;
  // Biển hay hồ khó phân biệt: hai bên ngang ngửa thì gọi chung.
  const water = SCENES.filter(s => s.id === 'sea' || s.id === 'lake').map(s => sum.get(s) || 0);
  const mixed = (best[0].id === 'sea' || best[0].id === 'lake') && Math.min(...water) > .25 * best[1];
  return { id: best[0].id, name: mixed ? 'cảnh sông nước' : best[0].name, score: best[1], total };
}

// Bộ đọc tên tự train thêm (hơn 11.000 ảnh có người khoanh vật và ghi tên, gồm cả món Việt): 151 tên, thứ tự khớp với ai/things.bin.
// Không dấu: món ăn, dấu chấm: đồ vật, dấu sao: con vật. Số 0 là "chẳng có gì đáng gọi tên".
const THINGS = [null, ...(
  'tách cà phê,ly,trà,ấm trà,bia,ly vang,cocktail,nước ép,chai,lon nước,bánh kem,bánh ngọt,bánh quy,bánh donut,'
  + 'bánh vòng,bánh mì,bánh mì kẹp,burger,hot dog,pizza,mì Ý,sushi,bánh taco,khoai chiên,bánh kếp,kem,kẹo,salad,phô mai,'
  + 'trứng,tôm,cua,hàu sò,dâu tây,táo,chuối,cam,chanh,nho,dưa hấu,dứa,đào,lựu,cà chua,ớt chuông,nấm,bí ngô,rau,món ăn,'
  + '.hoa,.hoa hồng,.hoa ly,.hoa oải hương,.hoa hướng dương,.chậu cây,.bình hoa,.ô tô,.xe tải,.xe buýt,.xe máy,.xe đạp,'
  + '.tàu hoả,.thuyền,.máy bay,.trực thăng,.bóng bay,.máy ảnh,.điện thoại,.laptop,.màn hình,.bàn phím,.chuột máy tính,'
  + '.tai nghe,.đồng hồ,.sách,.đàn guitar,.đàn piano,.đàn violin,.trống,.micro,.giày,.dép,.túi xách,.ba lô,.vali,.mũ,'
  + '.kính mắt,.trang sức,.mỹ phẩm,.nước hoa,.ô,.nến,.đèn,.đèn lồng,*gấu bông,.búp bê,.đồ chơi,.tượng,.tranh ảnh,'
  + '.cây thông,.gối,.ghế,.sofa,.giường,.bàn,.đài phun nước,.quả bóng,.lều,*chó,*mèo,*chim,*vịt,*gà,*cá,*sứa,*ngựa,'
  + '*trâu bò,*dê cừu,*hươu nai,*khỉ,*thỏ,*chuột nhỏ,*sóc,*lợn,*voi,*mèo lớn,*gấu,*cáo,*rùa,*thằn lằn,*rắn,*ếch,*bướm,'
  + '*côn trùng,*ốc sên,tô bún phở,gỏi cuốn,bánh xèo,đĩa cơm,trà sữa,nồi lẩu,dimsum,tokbokki,gà rán,sầu riêng,thanh long,'
  + 'xoài,.hoa sen,.hoa đào,.hoa tulip,.bó hoa'
).split(',').map(t => t[0] === '.' ? { kind: 'thing', name: t.slice(1) } : t[0] === '*' ? { kind: 'animal', name: t.slice(1) } : { kind: 'food', name: t })];
// Chưa chắc là loại nào nhưng chắc cả nhóm thì gọi tên chung: "hoa" vẫn hơn là đoán bừa hoa gì.
const GROUPS = Object.entries({
  'đồ uống': 'tách cà phê,ly,trà,bia,ly vang,cocktail,nước ép,trà sữa,lon nước,chai',
  'bánh': 'bánh kem,bánh ngọt,bánh quy,bánh donut,bánh vòng,bánh mì,bánh kếp',
  'hoa': '.hoa,hoa hồng,hoa ly,hoa oải hương,hoa hướng dương,hoa sen,hoa đào,hoa tulip,bó hoa',
  'trái cây': 'dâu tây,táo,chuối,cam,chanh,nho,dưa hấu,dứa,đào,lựu,sầu riêng,thanh long,xoài,cà chua',
  'món ăn': 'món ăn,mì Ý,salad,đĩa cơm,tô bún phở,bánh mì kẹp,burger,hot dog,pizza,sushi,bánh taco,khoai chiên,gà rán,tôm,cua,hàu sò,trứng,phô mai,'
    + 'tokbokki,nồi lẩu,dimsum,gỏi cuốn,bánh xèo,rau,ớt chuông,nấm,kẹo,kem,bánh kem,bánh ngọt,bánh quy,bánh donut,bánh vòng,bánh mì,bánh kếp',
  'nhạc cụ': '.đàn guitar,đàn piano,đàn violin,trống,micro',
  'xe': '.ô tô,xe tải,xe buýt,xe máy,xe đạp',
  'chim': '*chim,vịt,gà',
  'con vật': '*chó,mèo,chim,vịt,gà,ngựa,trâu bò,dê cừu,hươu nai,khỉ,thỏ,chuột nhỏ,sóc,lợn,voi,mèo lớn,gấu,cáo,rùa,thằn lằn,rắn,ếch,cá',
  'côn trùng': '*bướm,côn trùng,ốc sên',
  'túi': '.túi xách,ba lô,vali',
  'giày dép': '.giày,dép',
  'đồ chơi': '.gấu bông,búp bê,đồ chơi,quả bóng',
  'đèn': '.đèn,đèn lồng,nến',
  'bàn ghế': '.ghế,sofa,giường,bàn',
}).map(([name, of]) => {
  const mark = of[0], ids = (mark === '.' || mark === '*' ? of.slice(1) : of).split(',').map(n => THINGS.findIndex(t => t?.name === n));
  return { name, kind: { '.': 'thing', '*': 'animal' }[mark] || 'food', ids };
}).sort((a, b) => a.ids.length - b.ids.length);
// Vật nền hiếm khi là thứ người ta muốn chụp.
const BACK = new Set(['ghế', 'sofa', 'giường', 'bàn', 'bàn ghế', 'gối', 'màn hình', 'bàn phím', 'chuột máy tính']);
// p: xác suất của từng tên. Trả về { kind, name, score, minor } hoặc null. one: mức chắc để gọi đích danh, all: để gọi tên chung.
export function thingFrom(p, one = .35, all = .55) {
  let k = 0; for (let i = 1; i < p.length; i++) if (p[i] > p[k]) k = i;
  const say = (t, score) => ({ kind: t.kind, name: t.name, score, minor: BACK.has(t.name) });
  if (k && p[k] >= one) return say(THINGS[k], p[k]);
  for (const g of GROUPS) { const s = g.ids.reduce((a, i) => a + p[i], 0); if (s >= all) return say(g, s); }
  return null;
}