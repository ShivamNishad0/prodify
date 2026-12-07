'use client';

import { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import apiClient from '@/core/api/client';

interface Message {
    id: number;
    text: string;
    sender: 'user' | 'bot';
    timestamp: Date;
}

const SupportCenter = () => {
    // Chatbot State
    const [messages, setMessages] = useState<Message[]>([
        { id: 1, text: "Hi! I'm your Prodify assistant. How can I help you today?", sender: 'bot', timestamp: new Date() }
    ]);
    const [input, setInput] = useState('');
    const [isTyping, setIsTyping] = useState(false);
    const chatEndRef = useRef<HTMLDivElement>(null);

    // Portal Ticket State
    const [portalName, setPortalName] = useState('');
    const [portalEmail, setPortalEmail] = useState('');
    const [portalSubject, setPortalSubject] = useState('');
    const [portalCategory, setPortalCategory] = useState('General');
    const [portalPriority, setPortalPriority] = useState<'low' | 'medium' | 'high' | 'urgent'>('medium');
    const [comment, setComment] = useState('');
    const [createdTicketNumber, setCreatedTicketNumber] = useState('');
    const [isSubmitted, setIsSubmitted] = useState(false);

    const scrollToBottom = () => {
        chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    };

    useEffect(() => {
        scrollToBottom();
    }, [messages]);

    const handleSendMessage = (e: React.FormEvent) => {
        e.preventDefault();
        if (!input.trim()) return;

        const userMsg: Message = {
            id: Date.now(),
            text: input,
            sender: 'user',
            timestamp: new Date()
        };

        setMessages(prev => [...prev, userMsg]);
        setInput('');
        setIsTyping(true);

        // Simulate bot response
        setTimeout(() => {
            const botMsg: Message = {
                id: Date.now() + 1,
                text: "Thanks for reaching out! A member of our team will get back to you shortly, or I can try to answer more specific questions about our CRM features.",
                sender: 'bot',
                timestamp: new Date()
            };
            setMessages(prev => [...prev, botMsg]);
            setIsTyping(false);
        }, 1500);
    };

    const handlePortalSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        try {
            const res = await apiClient.post('/tickets/portal', {
                name: portalName,
                email: portalEmail,
                subject: portalSubject,
                category: portalCategory,
                priority: portalPriority,
                description: comment,
            });
            setCreatedTicketNumber(res.data?.ticketNumber || '');
            setIsSubmitted(true);
            setPortalSubject('');
            setComment('');
        } catch (err) {
            console.error('Portal ticket submission failed', err);
        }
    };

    return (
        <div className="max-w-6xl mx-auto px-4 py-12 flex flex-col lg:flex-row gap-8">
            {/* Chatbot Section */}
            <div className="flex-1 flex flex-col bg-white rounded-3xl border border-slate-100 shadow-xl overflow-hidden min-h-[600px]">
                <div className="bg-brand-primary p-6 text-white flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center font-bold text-xl">P</div>
                        <div>
                            <h2 className="font-bold text-lg leading-tight">Prodify Assistant</h2>
                            <p className="text-xs text-brand-primary-light flex items-center gap-1">
                                <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />
                                Always online
                            </p>
                        </div>
                    </div>
                </div>

                <div className="flex-1 overflow-y-auto p-6 space-y-4 bg-slate-50/50">
                    <AnimatePresence>
                        {messages.map((msg) => (
                            <motion.div
                                key={msg.id}
                                initial={{ opacity: 0, y: 10, scale: 0.95 }}
                                animate={{ opacity: 1, y: 0, scale: 1 }}
                                className={`flex ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}
                            >
                                <div className={`max-w-[80%] p-4 rounded-2xl text-sm shadow-sm ${msg.sender === 'user'
                                    ? 'bg-brand-primary text-white rounded-tr-none'
                                    : 'bg-white text-slate-700 border border-slate-100 rounded-tl-none'
                                    }`}>
                                    {msg.text}
                                    <div className={`text-[10px] mt-1 opacity-50 ${msg.sender === 'user' ? 'text-right' : 'text-left'}`}>
                                        {msg.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                    </div>
                                </div>
                            </motion.div>
                        ))}
                    </AnimatePresence>
                    {isTyping && (
                        <div className="flex justify-start">
                            <div className="bg-white border border-slate-100 p-4 rounded-2xl rounded-tl-none shadow-sm flex gap-1">
                                <span className="w-1.5 h-1.5 bg-slate-300 rounded-full animate-bounce" />
                                <span className="w-1.5 h-1.5 bg-slate-300 rounded-full animate-bounce [animation-delay:0.2s]" />
                                <span className="w-1.5 h-1.5 bg-slate-300 rounded-full animate-bounce [animation-delay:0.4s]" />
                            </div>
                        </div>
                    )}
                    <div ref={chatEndRef} />
                </div>

                <form onSubmit={handleSendMessage} className="p-4 bg-white border-t border-slate-100 flex gap-2">
                    <input
                        type="text"
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        placeholder="Type your message..."
                        className="flex-1 bg-slate-50 border-none rounded-2xl px-5 py-3 text-sm focus:ring-2 focus:ring-brand-primary/20 outline-none transition-all"
                    />
                    <button
                        type="submit"
                        className="w-12 h-12 rounded-2xl bg-brand-primary text-white flex items-center justify-center hover:bg-brand-primary-dark transition-colors shadow-lg shadow-brand-primary/20"
                    >
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon></svg>
                    </button>
                </form>
            </div>

            {/* Web Portal Ticket Submission */}
            <div className="w-full lg:w-[420px]">
                <div className="bg-white p-8 rounded-3xl border border-slate-100 shadow-xl sticky top-8">
                    <h2 className="text-2xl font-bold text-slate-900 mb-2">Submit Support Ticket</h2>
                    <p className="text-sm text-slate-500 mb-6">Create a ticket directly from our support portal.</p>

                    {isSubmitted ? (
                        <motion.div
                            initial={{ opacity: 0, scale: 0.9 }}
                            animate={{ opacity: 1, scale: 1 }}
                            className="bg-green-50 text-green-700 p-6 rounded-2xl text-center space-y-2"
                        >
                            <div className="w-12 h-12 bg-green-100 text-green-600 rounded-full flex items-center justify-center mx-auto mb-2">
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
                            </div>
                            <h3 className="font-bold m-0">Ticket Created!</h3>
                            {createdTicketNumber && (
                                <p className="text-sm font-bold m-0">Reference: {createdTicketNumber}</p>
                            )}
                            <p className="text-xs opacity-80 m-0">Our support team has received your request.</p>
                            <button
                                type="button"
                                onClick={() => setIsSubmitted(false)}
                                className="mt-2 px-4 py-1.5 bg-green-600 text-white text-xs font-bold rounded-lg"
                            >
                                Submit Another
                            </button>
                        </motion.div>
                    ) : (
                        <form onSubmit={handlePortalSubmit} className="space-y-4">
                            <div className="grid grid-cols-2 gap-2">
                                <input
                                    required
                                    placeholder="Your Name *"
                                    value={portalName}
                                    onChange={(e) => setPortalName(e.target.value)}
                                    className="w-full bg-slate-50 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-brand-primary/20"
                                />
                                <input
                                    required
                                    type="email"
                                    placeholder="Your Email *"
                                    value={portalEmail}
                                    onChange={(e) => setPortalEmail(e.target.value)}
                                    className="w-full bg-slate-50 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-brand-primary/20"
                                />
                            </div>
                            <input
                                required
                                placeholder="Subject *"
                                value={portalSubject}
                                onChange={(e) => setPortalSubject(e.target.value)}
                                className="w-full bg-slate-50 rounded-xl px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-brand-primary/20"
                            />
                            <div className="grid grid-cols-2 gap-2">
                                <select
                                    value={portalCategory}
                                    onChange={(e) => setPortalCategory(e.target.value)}
                                    className="w-full bg-slate-50 rounded-xl px-3 py-2.5 text-sm outline-none"
                                >
                                    <option value="General">General</option>
                                    <option value="Billing">Billing</option>
                                    <option value="Technical">Technical</option>
                                    <option value="Account">Account</option>
                                    <option value="Bug">Bug</option>
                                </select>
                                <select
                                    value={portalPriority}
                                    onChange={(e) => setPortalPriority(e.target.value as any)}
                                    className="w-full bg-slate-50 rounded-xl px-3 py-2.5 text-sm outline-none capitalize"
                                >
                                    <option value="low">Low Priority</option>
                                    <option value="medium">Medium Priority</option>
                                    <option value="high">High Priority</option>
                                    <option value="urgent">Urgent</option>
                                </select>
                            </div>
                            <textarea
                                required
                                value={comment}
                                onChange={(e) => setComment(e.target.value)}
                                placeholder="Describe your issue..."
                                className="w-full bg-slate-50 border-none rounded-2xl px-4 py-3 text-sm focus:ring-2 focus:ring-brand-primary/20 outline-none transition-all min-h-[110px] resize-none"
                            />
                            <button
                                type="submit"
                                className="w-full py-3.5 bg-brand-text-primary text-white font-bold rounded-2xl hover:bg-black transition-colors shadow-lg shadow-black/10"
                            >
                                Submit Ticket
                            </button>
                        </form>
                    )}
                </div>
            </div>
        </div>
    );
};

export default SupportCenter;
