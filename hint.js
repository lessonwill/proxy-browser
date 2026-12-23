function paint(data){
  document.body.className=(data.dark?'dark ':'')+(data.link?'link':'');
  document.querySelector('#title').textContent=data.link||data.title;
  document.querySelector('#host').textContent=data.host||'';
  const image=document.querySelector('img');image.hidden=!data.image;
  if(data.image)image.src=data.image;else image.removeAttribute('src');
}