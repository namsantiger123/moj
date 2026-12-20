/* MOJ 서버 설정.
   url, key: Supabase 대시보드 → Project Settings → API Keys (또는 상단 Connect)에서
     Project URL과 publishable 키(sb_publishable_… 또는 anon public)를 복사해 넣는다.
     publishable 키는 공개해도 되는 키다. service_role / secret 키는 절대 넣지 말 것.
   loginDomain: 사이트 주소(예: myname.github.io). 아이디를 로그인용 이메일 꼴로 바꿀 때 쓴다.
     실제로 메일을 보내지 않는다. 한 번 정하면 바꾸지 말 것 (바꾸면 기존 회원이 로그인하지 못함).
   url, key가 비어 있으면 서버 없이 이 기기에만 기록하는 방식으로 돈다. */
window.MOJ_CONFIG = {
  url: 'https://glzhodeyqaohvqfjomzc.supabase.co',
  key: 'sb_publishable_gZ-hepA3Urlt3DlqPwasQQ__FGeEP54',
  loginDomain: 'namsantiger123.github.io',
};
