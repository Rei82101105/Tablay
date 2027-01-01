// Shared controls use a 20-unit drawing grid. At 125% a regular line is
// two device pixels wide. Legacy paths use a 24-unit grid.
const symbol20=(d,weight=1.6)=>({d,weight,box:20})
const icons={
 cornerSettings:symbol20('M8.3 2.6a1 1 0 0 1 1-.8h1.4a1 1 0 0 1 1 .8l.3 1.3 1.6.9 1.3-.4a1 1 0 0 1 1.2.4l.8 1.4a1 1 0 0 1-.2 1.3l-1 .9v3.2l1 .9a1 1 0 0 1 .2 1.3l-.8 1.4a1 1 0 0 1-1.2.4l-1.3-.4-1.6.9-.3 1.3a1 1 0 0 1-1 .8H9.3a1 1 0 0 1-1-.8L8 16.1l-1.6-.9-1.3.4a1 1 0 0 1-1.2-.4l-.8-1.4a1 1 0 0 1 .2-1.3l1-.9V8.4l-1-.9a1 1 0 0 1-.2-1.3l.8-1.4a1 1 0 0 1 1.2-.4l1.3.4L8 3.9ZM13 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',1.5),
 paint:symbol20('M3.6 2.4h12.8q2 0 2 2v11.2q0 2-2 2H3.6q-2 0-2-2V4.4q0-2 2-2ZM1.6 14.3l5-5 4.3 4.3 3.1-3.1 4.4 4.4M13.2 6.6h.35'),
 lens:symbol20('M15.2 8.4a6.8 6.8 0 1 1-13.6 0 6.8 6.8 0 1 1 13.6 0ZM13.2 13.2l5 5'),
 context:symbol20('M4 2.4h12q1.6 0 1.6 1.6v12q0 1.6-1.6 1.6H4q-1.6 0-1.6-1.6V4q0-1.6 1.6-1.6ZM5.6 6.4h8.8M5.6 10h6.4M5.6 13.6h4'),
 archive:symbol20('M1.6 2.4h16.8v4H1.6zM3.2 6.4v10q0 1.2 1.2 1.2h11.2q1.2 0 1.2-1.2v-10M8 10.4h4'),
 settings:symbol20('M1.6 4.4h3.2m4 0h9.6M1.6 10h9.6m4 0h3.2M1.6 15.6h3.2m4 0h9.6 M8.8 4.4a2 2 0 1 1-4 0 2 2 0 1 1 4 0M15.2 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0M8.8 15.6a2 2 0 1 1-4 0 2 2 0 1 1 4 0'),
 sliders:symbol20('M1.6 5.6h4m4.8 0h8M1.6 14.4h8m4.8 0h4M10.4 5.6a2.4 2.4 0 1 1-4.8 0 2.4 2.4 0 1 1 4.8 0M14.4 14.4a2.4 2.4 0 1 1-4.8 0 2.4 2.4 0 1 1 4.8 0'),
 globe:symbol20('M18.4 10a8.4 8.4 0 1 1-16.8 0 8.4 8.4 0 1 1 16.8 0ZM1.6 10h16.8M10 1.6c-5.1 4.2-5.1 12.6 0 16.8 5.1-4.2 5.1-12.6 0-16.8Z'),
 edit:symbol20('M2.4 17.6l.8-4.8L14 2a1 1 0 0 1 1.4 0L18 4.6a1 1 0 0 1 0 1.4L7.2 16.8ZM11.6 4.4l4 4'),
 trash:symbol20('M2.4 5.6h15.2M7.2 5.6V2.4h5.6v3.2M4.4 5.6l.8 12h9.6l.8-12M8 9v5m4-5v5'),
 history:symbol20('m7.2 4-5 5 5 5M2.4 9h9.2a5.6 5.6 0 0 1 5.6 5.6v1.8'),
 downfile:symbol20('M10 2.4v10.4M6 8.8l4 4 4-4M2.4 13.6v4h15.2v-4'),
 upload:symbol20('M10 12.8V2.4M6 6.4l4-4 4 4M2.4 13.6v4h15.2v-4'),
 down:symbol20('m5.2 7.6 4.8 4.8 4.8-4.8',2),
 right:symbol20('m7.6 5.2 4.8 4.8-4.8 4.8',2),
 left:symbol20('m12.4 5.2-4.8 4.8 4.8 4.8',2),
 check:symbol20('m3.2 10.4 4.4 4.4L16.8 5.6',1.8),
 plus:symbol20('M3.6 10h12.8M10 3.6v12.8'),
 close:symbol20('M5 5l10 10M5 15 15 5',1.8)
}
function iconSpec(key){
 const s=Object.hasOwn(icons,key)?icons[key]:icons.globe
 return typeof s==='string'?{d:s,weight:2,box:24}:s
}
function icon(key){
 const {d,weight,box}=iconSpec(key)
 return '<svg class="uiIcon" viewBox="0 0 '+box+' '+box+'" fill="none" stroke="currentColor" stroke-width="'+weight+'" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="'+d+'"/></svg>'
}
