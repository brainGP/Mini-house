'use client';
import {cloneElement,useEffect,useId,useRef} from 'react';
import {X} from 'lucide-react';
export function Button({variant='primary',className='',...props}){return <button className={`ui-button ${variant} ${className}`} {...props}/>;}
export function Card({className='',...props}){return <section className={`ui-card ${className}`} {...props}/>;}
export function Badge({className='',...props}){return <span className={`ui-badge ${className}`} {...props}/>;}
export function Separator(){return <hr className="ui-separator"/>;}
export function Tooltip({text,children}){const id=useId();return <span className="ui-tooltip">{cloneElement(children,{'aria-describedby':id})}<span role="tooltip" id={id}>{text}</span></span>;}
export function Tabs({children}){return <nav className="main-tabs" aria-label="Үндсэн навигаци">{children}</nav>;}
export function Dialog({open,onOpenChange,title,description,children}){
  const ref=useRef(null),id=useId();
  useEffect(()=>{
    const dialog=ref.current;
    if(open){if(!dialog.open)dialog.showModal();const prior=document.body.style.overflow;document.body.style.overflow='hidden';return()=>{document.body.style.overflow=prior;if(dialog.open)dialog.close();};}
    if(dialog.open)dialog.close();
  },[open]);
  return <dialog ref={ref} className="ui-dialog" aria-labelledby={`${id}-title`} aria-describedby={description?`${id}-description`:undefined} onCancel={e=>{e.preventDefault();onOpenChange(false);}} onClick={e=>{if(e.target===e.currentTarget){const box=e.currentTarget.getBoundingClientRect();if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)onOpenChange(false);}}}>
    <header className="dialog-header"><div><h2 id={`${id}-title`}>{title}</h2>{description&&<p id={`${id}-description`}>{description}</p>}</div><Button variant="ghost" onClick={()=>onOpenChange(false)} aria-label="Хаах" autoFocus><X size={20}/></Button></header>
    <div className="dialog-body">{children}</div>
  </dialog>;
}
