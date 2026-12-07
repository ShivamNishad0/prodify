import MainLayout from '@/layouts/MainLayout';
import ProtectedRoute from '@/features/auth/components/ProtectedRoute';
import ContactsManagement from '@/features/contacts/components/ContactsManagement';

export const metadata = {
    title: 'Contacts - Prodify CRM',
};

export default function ContactsPage() {
    return (
        <ProtectedRoute>
            <MainLayout>
                <ContactsManagement />
            </MainLayout>
        </ProtectedRoute>
    );
}
