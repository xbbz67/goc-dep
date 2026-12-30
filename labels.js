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
