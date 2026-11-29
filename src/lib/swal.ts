import Swal from 'sweetalert2';

export function showSuccessToast(title: string, text?: string): Promise<unknown> {
  return Swal.fire({
    icon: 'success',
    title,
    text,
    confirmButtonColor: '#1e3a8a',
    timer: 2600,
    timerProgressBar: true,
  });
}

export function showErrorAlert(title: string, text?: string): Promise<unknown> {
  return Swal.fire({
    icon: 'error',
    title,
    text,
    confirmButtonColor: '#1e3a8a',
  });
}

export function showWarningAlert(title: string, text?: string): Promise<unknown> {
  return Swal.fire({
    icon: 'warning',
    title,
    text,
    confirmButtonColor: '#1e3a8a',
  });
}

export async function confirmAction(params: {
  title: string;
  text: string;
  confirmButtonText?: string;
  icon?: 'warning' | 'question' | 'info';
  destructive?: boolean;
}): Promise<boolean> {
  const result = await Swal.fire({
    icon: params.icon || 'warning',
    title: params.title,
    text: params.text,
    showCancelButton: true,
    confirmButtonText: params.confirmButtonText || 'Confirm',
    cancelButtonText: 'Cancel',
    confirmButtonColor: params.destructive ? '#dc2626' : '#1e3a8a',
    cancelButtonColor: '#64748b',
    reverseButtons: true,
  });
  return Boolean(result.isConfirmed);
}
