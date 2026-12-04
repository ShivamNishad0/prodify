import MainLayout from '@/layouts/MainLayout';
import ProtectedRoute from '@/features/auth/components/ProtectedRoute';
import KnowledgeBase from '@/features/kb/components/KnowledgeBase';

export const metadata = {
    title: 'Knowledge Base - Prodify CRM',
};

export default function KnowledgeBasePage() {
    return (
        <ProtectedRoute>
            <MainLayout>
                <KnowledgeBase />
            </MainLayout>
        </ProtectedRoute>
    );
}
