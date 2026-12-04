import MainLayout from '@/layouts/MainLayout';
import ProtectedRoute from '@/features/auth/components/ProtectedRoute';
import AiAssistant from '@/features/ai/components/AiAssistant';

export const metadata = {
    title: 'AI Assistant - Prodify CRM',
};

export default function AiPage() {
    return (
        <ProtectedRoute>
            <MainLayout>
                <AiAssistant />
            </MainLayout>
        </ProtectedRoute>
    );
}
