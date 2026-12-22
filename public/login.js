const form=document.querySelector('form'),input=form.querySelector('input'),msg=form.querySelector('[role=alert]'),submit=form.querySelector('button')
input.type='password'
input.oninput=()=>{input.value=input.value.replace(/\D/g,'');msg.textContent=''}
form.onsubmit=async e=>{
 e.preventDefault()
 submit.disabled=true
 try{
  const r=await fetch('/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:input.value})})
  const data=await r.json()
  if(r.ok&&data.ok){input.value='';location.reload();return}
  msg.textContent=data.error||'请重新输入'
  input.select()
 }catch{msg.textContent='连接失败，请稍后再试'}
 finally{submit.disabled=false}
}
