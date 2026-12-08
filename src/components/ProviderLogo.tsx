import React from 'react';
type Props={provider:string; className?:string};
export const ProviderLogo:React.FC<Props>=({provider,className=''})=>{
 const common={width:34,height:34,viewBox:'0 0 40 40',className,role:'img' as const,'aria-label':provider};
 switch(provider){
 case 'google-calendar':return <svg {...common}><rect x="4" y="5" width="32" height="30" rx="7" fill="#4285F4"/><rect x="4" y="12" width="32" height="23" rx="5" fill="#fff"/><path d="M4 12h32v6H4z" fill="#34A853"/><path d="M10 4v8M30 4v8" stroke="#EA4335" strokeWidth="3" strokeLinecap="round"/><path d="M12 23h5v5h-5zM22 23h5v5h-5z" fill="#4285F4"/><path d="M20 19h7v2h-7z" fill="#FBBC04"/></svg>;
 case 'todoist':return <svg {...common}><circle cx="20" cy="20" r="18" fill="#E44332"/><path d="M10 13.5l3.2 2.3 3.2-2.3M10 20l3.2 2.3 3.2-2.3M20 13.5l3.2 2.3 3.2-2.3" stroke="#fff" strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round" fill="none"/><path d="M20 20l3.2 2.3 3.2-2.3" stroke="#fff" strokeWidth="2.7" strokeLinecap="round" fill="none"/></svg>;
 case 'notion':return <svg {...common}><rect x="3" y="3" width="34" height="34" rx="6" fill="#fff" stroke="#d8d8d8"/><path d="M11 11.5l14-1.2 4 2v16l-14 1.2-4-2z" fill="#fff" stroke="#111" strokeWidth="1.5"/><path d="M15 25V15l8 10V15" fill="none" stroke="#111" strokeWidth="2.5" strokeLinejoin="round"/></svg>;
 case 'outlook':return <svg {...common}><rect x="4" y="7" width="32" height="26" rx="4" fill="#0078D4"/><path d="M4 12l16 11 16-11" fill="none" stroke="#8CC8FF" strokeWidth="2.5"/><rect x="2" y="10" width="18" height="20" rx="3" fill="#0A5BA8"/><path d="M7 15l8 0 0 10-8 0z" fill="#fff" opacity=".18"/><text x="11" y="24" fontSize="13" fontWeight="800" fill="#fff">O</text></svg>;
 case 'ticktick':return <svg {...common}><rect x="3" y="3" width="34" height="34" rx="10" fill="#fff"/><path d="M10 20l7 7 14-15" fill="none" stroke="#22C55E" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round"/></svg>;
 case 'trello':return <svg {...common}><rect x="3" y="3" width="34" height="34" rx="7" fill="#1676D2"/><rect x="9" y="9" width="9" height="17" rx="2" fill="#fff"/><rect x="22" y="9" width="9" height="12" rx="2" fill="#fff"/></svg>;
 default:return <svg {...common}><circle cx="20" cy="20" r="17" fill="#64748b"/><text x="20" y="26" textAnchor="middle" fontSize="17" fontWeight="800" fill="#fff">{provider[0]}</text></svg>
 }
};
