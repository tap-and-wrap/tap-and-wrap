export default function ProductWhatsApp({ href, className, enquiry = false }) {
  return <a className={`${className} product-whatsapp-action`} href={href} target="_blank" rel="noopener noreferrer">
    <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M4.1 16.8 3 21l4.3-1.1A9 9 0 1 0 4.1 16.8Z"/>
      <path fill="currentColor" stroke="none" d="M8.3 6.9c.3-.1.7 0 .8.3l1 2.1c.1.4-.2.7-.6 1.1-.2.2-.3.4-.1.7.8 1.4 2 2.4 3.5 3 .3.1.5.1.7-.2l.8-1c.2-.2.4-.3.7-.1l2.1 1c.3.2.3.4.2.8-.2 1.2-1.4 1.9-2.5 1.9-1.3 0-3.7-1-5.7-3.1-1.5-1.5-2.2-3-2.2-4.1 0-1 .6-2.2 1.3-2.4Z"/>
    </svg>
    {enquiry ? 'Enquire on WhatsApp' : 'Ask on WhatsApp'}
  </a>;
}
