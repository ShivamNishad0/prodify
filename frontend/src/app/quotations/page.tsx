import MainLayout from '@/layouts/MainLayout';
import ProtectedRoute from '@/features/auth/components/ProtectedRoute';
import QuotationsManagement from '@/features/quotations/components/QuotationsManagement';

export const metadata = {
    title: 'Quotations - Prodify CRM',
};

export default function QuotationsPage() {
    return (
        <ProtectedRoute>
            <MainLayout>
                <QuotationsManagement />
            </MainLayout>
        </ProtectedRoute>
    );
}
