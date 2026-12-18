(() => {
  const keys = 'bg panel raised well field ink ink2 muted line line2 accent accentInk tint mark trace face faceInk faceMeta faceLine faceAccent faceTrace'.split(' ');
  const palettes = [
    ['ion','dark','深海电弧','091326 102039 1b3050 0c1930 091529 e6f3ff c2d6ee 99afcb 2a4160 587595 63dcff 082133 123753 49c7f8 c6ee74 10294b e6f3ff c2d6ee 587595 63dcff c6ee74'],
    ['kiln','dark','铸造车间','141313 201f1d 2e2925 191816 141310 f9f2e5 d9cfbe b9ab98 453d34 786758 ffa760 2b1304 3e2c1e ed8c41 81e2ca 2d251e f9f2e5 d9cfbe 786758 ffa760 81e2ca'],
    ['phosphor','dark','磷光终端','071915 0e241f 16322b 0c1e1a 061712 e3faf2 beddd1 99bcb0 294940 527d70 68f9bd 07281c 103e30 3fcb93 f6e88d 0f302b e3faf2 beddd1 527d70 68f9bd f6e88d'],
    ['uv','dark','紫外曝光','171329 211c37 30294a 1b172f 151127 f5efff dad1f5 b8aad5 473966 796595 c6adff 281242 392a5a a881fb ff91bd 30244d f5efff dad1f5 796595 c6adff ff91bd'],
    ['oxide','dark','赤铁矿','14181f 1e242d 2c333f 191e25 13171c f5f6fb d3d8e3 adb5c4 3e4857 727e93 ff897c 2c0e09 46272a f16d61 91d7ff 302226 f5f6fb d3d8e3 727e93 ff897c 91d7ff'],
    ['ceramic','light','白瓷钴蓝','e2e9f1 fcfdff f0f4fb ebf1fa ffffff 122846 344d6d 526580 c0cfe2 8297b5 184cc6 ffffff dce8ff 275fe0 006966 eaf3ff 122846 344d6d 8297b5 184cc6 006966'],
    ['linen','light','琥珀工票','e9e0cf fffbf1 f6efde f2e9d7 fffdf8 322618 594734 6b5947 d5c5ac 9b876b 9d4000 ffffff fae3c7 b95001 51452f f7ecd2 322618 594734 9b876b 9d4000 51452f'],
    ['celadon','light','青瓷面板','dae9e6 f6fdfa e9f6f1 e1efea ffffff 112f2b 36534d 486961 b8d1ca 799d93 006454 ffffff ceeee4 007c65 674195 dbf5ed 112f2b 36534d 799d93 006454 674195'],
    ['alloy','light','钛银石墨','dbdee1 fafbfc eef0f2 e6e9ec ffffff 181e26 39434e 586370 c7cdd4 84909c 253342 ffffff dce2e9 344454 b3351f e5e9ee 181e26 39434e 84909c 253342 b3351f'],
    ['lilac','light','光刻紫','e7e2f2 fdfbff f2effa eee9f8 ffffff 281f43 4e4269 675981 d3cae6 9586b2 6431a9 ffffff eae0ff 8144c3 a62565 f0e9ff 281f43 4e4269 9586b2 6431a9 a62565']
  ].map(([id,tone,name,colors]) => ({
    id, tone, name, colors: Object.fromEntries(colors.split(' ').map((hex,index) => [keys[index], '#'+hex]))
  }));
  function apply(id,root=document.documentElement) {
    const palette = palettes.find(item => item.id === id) || palettes[0];
    root.dataset.theme = palette.tone;
    root.dataset.palette = palette.id;
    for (const [key,value] of Object.entries(palette.colors)) root.style.setProperty('--'+key,value);
    if (root !== document.documentElement) {
      for (const [key,token] of Object.entries({bg2:'panel',panel2:'well',gold:'accent',gold2:'ink',paper:'ink',jade:'trace',seal:'mark'})) {
        root.style.setProperty('--'+key, palette.colors[token]);
      }
    }
    return palette;
  }
  let saved;
  try { saved = localStorage.getItem('zhiwo.palette'); } catch {}
  window.ZhiwoPalettes = { palettes, apply, initial:apply(saved) };
})();
