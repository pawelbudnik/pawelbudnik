import Link from 'next/link';
import React, { useEffect, useRef, useState } from 'react';
import { HiOutlineChevronDoubleUp } from 'react-icons/hi';
import LinkedinIcon from './media_icons/LinkedinIcon';
import GithubIcon from './media_icons/GithubIcon';
import EmailIcon from './media_icons/EmailIcon';
import ResumeIcon from './media_icons/ResumeIcon';
import emailjs from 'emailjs-com';
import Image from 'next/image';

const Contact = (): JSX.Element => {
  const form = useRef<HTMLFormElement>(null);
  const serviceId = process.env.NEXT_PUBLIC_SERVICE_ID;
  const templateId = process.env.NEXT_PUBLIC_TEMPLATE_ID;
  const publicKey = process.env.NEXT_PUBLIC_KEY;
  const [token, setToken] = useState('');
  const [sending, setSending] = useState(false);

  // A signed "form shown at" token: the server rejects instant (bot) submissions
  const fetchToken = () => fetch('/api/contact/').then((r) => r.json()).then((d) => setToken(d.token || '')).catch(() => undefined);
  useEffect(() => { fetchToken(); }, []);

  const sendEmail = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!form.current || sending) return;
    setSending(true);
    const data = Object.fromEntries(new FormData(form.current).entries());
    try {
      const r = await fetch('/api/contact/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...data, token }),
      });
      const result = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(result.error || 'Message could not be sent :(');
      if (result.fallback && serviceId && templateId && publicKey) {
        await emailjs.sendForm(serviceId, templateId, form.current, publicKey);
      }
      alert('Message sent Successfully!');
      form.current.reset();
    } catch (err) {
      alert((err as Error).message || 'Message could not be sent :(');
    } finally {
      setSending(false);
      fetchToken();
    }
  };
  
  return (
    // contact div used to have "lg:h-screen" parameter instead of "h-full" but it was introducing a grey break point on laptop screen.
    <div id='contact' className='w-full h-full'> 
      <div className='dark:bg-gray-900'>

        <div className='max-w-[1240px] m-auto px-2 py-16 w-full'>
          <p className='text-xl tracking-widest uppercase text-[#0071C5]'>
            Contact
          </p>
          <h2 className='py-4 dark:text-gray-300'>Get in touch</h2>
          <div className='grid lg:grid-cols-5 gap-8'>

            {/* left */}
            <div className='col-span-3 lg:col-span-2 w-full h-full shadow-xl shadow-gray-400 dark:shadow-gray-700 rounded-xl p-4'>
              <div className='lg:p-4 h-full'>
                <div>
                  
                  <Image className='rounded-xl hover:scale-105 easie-in duration-100' src='/assets/img/contact_img.avif' alt='' width={420} height={250}/>
                </div>
                <div>
                  <h2 className='py-6 dark:text-gray-300'>Paweł Budnik</h2>
                  <p className='text-[#0071C5]'>Full-Stack Developer</p>
                  <p className='pt-6 dark:text-gray-300'>I am available for freelance projects or full-time positions. Contact me and let&#39;s have a chat.</p>
                </div>
                <div>
                  <p className='uppercase py-10 text-[#0071C5]'>Connect With Me</p>
                  <div className='flex items-center justify-between py-4'>
                    <LinkedinIcon />
                    <GithubIcon />
                    <EmailIcon />
                    <ResumeIcon />
                  </div>
                </div>
              </div>
            </div>
            
            {/* right */}
            <div className='col-span-3 w-full h-auto shadow-xl shadow-gray-400 dark:shadow-gray-700 roudned-xl lg:p-4'>
              <div className='p-4'>
                <form ref={form} onSubmit={sendEmail}>
                  <div className='grid md:grid-cols-2 gap-4 w-full py-2'>
                    <div className='flex flex-col'>
                      <label className='uppercase text-sm py-2 dark:text-gray-300'>Name</label>
                      <input className='border-2 rounded-lg p-3 flex border-gray-300' type='text' name='user_name' />
                    </div>
                    <div className='flex flex-col'>
                      <label className='uppercase text-sm py-2 dark:text-gray-300'>Phone Number</label>
                      <input className='border-2 rounded-lg p-3 flex border-gray-300' type='text' name='user_phone' />
                    </div>
                  </div>
                  <div className='flex flex-col py-2'>
                    <label className='uppercase text-sm py-2 dark:text-gray-300'>Email</label>
                    <input className='border-2 rounded-lg p-3 flex border-gray-300' type='email' name='user_email' />
                  </div>
                  <div className='flex flex-col py-2'>
                    <label className='uppercase text-sm py-2 dark:text-gray-300'>Subject</label>
                    <input className='border-2 rounded-lg p-3 flex border-gray-300' type='text' name='subject' />
                  </div>
                  <div className='flex flex-col py-2'>
                    <label className='uppercase text-sm py-2 dark:text-gray-300'>Message</label>
                    <textarea className='border-2 rounded-lg p-3 border-gray-300' rows={10} name='message'></textarea>
                  </div>
                  {/* Hidden from people; bots fill it in */}
                  <div aria-hidden='true' style={{ position: 'absolute', left: '-10000px', width: 1, height: 1, overflow: 'hidden' }}>
                    <label>Website<input type='text' name='website' tabIndex={-1} autoComplete='off' /></label>
                  </div>
                  <button type='submit' disabled={sending} className='w-full p-4 disabled:opacity-60 text-gray-100 mt-4 dark:shadow-gray-700 bg-blue-500 hover:bg-blue-600 transition-colors duration-100 ease-in-out'>{sending ? 'Sending…' : 'Send Message'}</button>
                </form>
              </div>
            </div>
          </div>
          <div className='flex justify-center py-12'>
            <Link href='/'>
              <div className='rounded-full shadow-lg shadow-gray-400 dark:shadow-gray-700 p-4 cursor-pointer hover:scale-110 ease-in duration-100'>
                <HiOutlineChevronDoubleUp className='text-[#0071C5]' size={30}/>
              </div>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export default Contact;