import MainLayout from '@/layouts/MainLayout';
import ProtectedRoute from '@/features/auth/components/ProtectedRoute';
import AccountsManagement from '@/features/accounts/components/AccountsManagement';

export const metadata = {
    title: 'Accounts - Prodify CRM',
};

export default function AccountsPage() {
    return (
        <ProtectedRoute>
            <MainLayout>
                <AccountsManagement />
            </MainLayout>
        </ProtectedRoute>
    );
}
