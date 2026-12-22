import { render, screen, fireEvent } from '@testing-library/react';
import { BeneficiaryForm } from '../BeneficiaryForm';
import type { CorridorSchema } from '../../types/corridor';

const ngSchema: CorridorSchema = {
  corridor: 'NG',
  fields: [
    {
      name: 'accountNumber',
      label: 'NUBAN Account Number',
      required: true,
      helpText: 'Enter your 10-digit NUBAN account number',
      format: /^\d{10}$/,
      formatError: 'Account number must be 10 digits',
    },
    {
      name: 'bankCode',
      label: 'Bank Code',
      required: true,
      helpText: 'Select your bank',
      format: /^\d{3}$/,
      formatError: 'Bank code must be 3 digits',
    },
  ],
};

const keSchema: CorridorSchema = {
  corridor: 'KE',
  fields: [
    {
      name: 'accountNumber',
      label: 'M-Pesa Number',
      required: true,
      helpText: 'Enter your 12-digit M-Pesa number',
      format: /^\d{12}$/,
      formatError: 'M-Pesa number must be 12 digits',
    },
    {
      name: 'bankCode',
      label: 'Bank Code',
      required: false,
      helpText: 'Optional bank code',
      format: /^\d{3}$/,
      formatError: 'Bank code must be 3 digits',
    },
  ],
};

describe('BeneficiaryForm corridor-specific schemas', () => {
  it('renders labels, required status, and help text from the selected corridor schema', () => {
    render(<BeneficiaryForm schema={ngSchema} onSubmit={jest.fn()} />);

    expect(screen.getByLabelText(/NUBAN Account Number/)).toBeInTheDocument();
    expect(screen.getByText('Enter your 10-digit NUBAN account number')).toBeInTheDocument();
    expect(screen.getByLabelText(/Bank Code/)).toBeInTheDocument();
    expect(screen.getByText('Select your bank')).toBeInTheDocument();
  });

  it('validates input against the corridor-specific format and shows the schema error', () => {
    const onSubmit = jest.fn();
    render(<BeneficiaryForm schema={ngSchema} onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText(/NUBAN Account Number/), {
      target: { value: '12345' },
    });
    fireEvent.change(screen.getByLabelText(/Bank Code/), {
      target: { value: '044' },
    });
    fireEvent.click(screen.getByRole('button', { name: /submit/i }));

    expect(screen.getByText('Account number must be 10 digits')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('submits when all required corridor fields are valid', () => {
    const onSubmit = jest.fn();
    render(<BeneficiaryForm schema={ngSchema} onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText(/NUBAN Account Number/), {
      target: { value: '0123456789' },
    });
    fireEvent.change(screen.getByLabelText(/Bank Code/), {
      target: { value: '044' },
    });
    fireEvent.click(screen.getByRole('button', { name: /submit/i }));

    expect(onSubmit).toHaveBeenCalledWith({
      accountNumber: '0123456789',
      bankCode: '044',
    });
  });

  it('clears incompatible values when the corridor changes', () => {
    const { rerender } = render(<BeneficiaryForm schema={ngSchema} onSubmit={jest.fn()} />);

    fireEvent.change(screen.getByLabelText(/NUBAN Account Number/), {
      target: { value: '0123456789' },
    });
    fireEvent.change(screen.getByLabelText(/Bank Code/), {
      target: { value: '044' },
    });

    rerender(<BeneficiaryForm schema={keSchema} onSubmit={jest.fn()} />);

    expect(screen.getByLabelText(/M-Pesa Number/)).toHaveValue('');
    expect(screen.getByLabelText(/Bank Code/)).toHaveValue('');
    expect(screen.getByText('Enter your 12-digit M-Pesa number')).toBeInTheDocument();
  });

  it('rejects invalid input for the new corridor after a schema change', () => {
    const onSubmit = jest.fn();
    const { rerender } = render(<BeneficiaryForm schema={ngSchema} onSubmit={onSubmit} />);

    rerender(<BeneficiaryForm schema={keSchema} onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText(/M-Pesa Number/), {
      target: { value: '0123456789' },
    });
    fireEvent.click(screen.getByRole('button', { name: /submit/i }));

    expect(screen.getByText('M-Pesa number must be 12 digits')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
